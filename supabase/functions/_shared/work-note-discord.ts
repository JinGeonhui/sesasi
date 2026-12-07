import { HttpError, type Environment } from './http.ts';
import { hashBytes, snowflake, type NoteGroup, type WorkNote, type NoteImage } from './work-note-model.ts';

export type SourceFile = { id: string; filename: string; size: number; url: string; content_type?: string; description?: string };
export type SourceMessage = { id: string; channel_id: string; content: string; timestamp: string; edited_timestamp?: string | null; author: { id: string; bot?: boolean }; webhook_id?: string; nonce?:string; attachments: SourceFile[]; type?: number; flags?: number; stickers?: unknown[]; sticker_items?: unknown[]; poll?: unknown; message_snapshots?: unknown[] };
export type NoteCandidate = { message: SourceMessage; group?: NoteGroup; fingerprint: string };
export async function sourceFingerprint(message: SourceMessage) {
  return hashBytes(JSON.stringify([message.id, message.channel_id, message.author.id, message.content, message.edited_timestamp ?? null,
    message.attachments.map(a => [a.id, a.filename, a.size, a.description ?? null])]));
}
export function isNoteSource(message: SourceMessage, author: string) {
  return message.author?.id === author && !message.author.bot && !message.webhook_id &&
    (Boolean(message.content?.trim()) || Boolean(message.attachments?.length));
}
export function checkSource(message: SourceMessage, author: string) {
  if (!isNoteSource(message, author)) throw new HttpError(403, 'NOTE_SCOPE');
  if (![0,19].includes(message.type ?? 0) || message.poll || message.message_snapshots?.length || message.sticker_items?.length || message.stickers?.length)
    throw new HttpError(422, 'NOTE_UNSUPPORTED');
}
type Channel = { id: string; guild_id: string; type: number; name: string; parent_id?: string; thread_metadata?: { archived: boolean; locked: boolean; archive_timestamp: string } };
export function createNoteDiscord(env: Environment, fetcher = fetch) {
  const channelId = env('DISCORD_NOTES_CHANNEL_ID') ?? '';
  const guildId = env('DISCORD_GUILD_ID') ?? '';
  const authorId = env('DISCORD_AUTHOR_ID') ?? '';
  const token = env('DISCORD_BOT_TOKEN') ?? '';
  const botId = env('DISCORD_APPLICATION_ID') ?? '';
  const configured = [channelId,guildId,authorId,botId].every(snowflake) && Boolean(token);
  function requireConfig() { if (!configured) throw new HttpError(503, 'NOTES_SETUP'); }
  async function api(path: string, init: RequestInit = {}, missing = false) {
    requireConfig();
    const response = await fetcher(`https://discord.com/api/v10/${path}`, { ...init, headers: { Authorization: `Bot ${token}`, ...(init.headers ?? {}) }, redirect: 'error', signal: AbortSignal.timeout(12000) });
    if (response.status === 204) return null;
    const data = await response.json().catch(() => null);
    if (missing && response.status === 404 && data?.code === 10008) return null;
    if (!response.ok) throw new HttpError(response.status === 429 ? 429 : 502, 'NOTE_DISCORD');
    return data;
  }
  async function scope(id: string): Promise<Channel> {
    if (!snowflake(id)) throw new HttpError(403, 'NOTE_SCOPE');
    const channel: Channel = await api(`channels/${id}`);
    if (!channel || channel.guild_id !== guildId || !(channel.id === channelId && channel.type === 0 || [11,12].includes(channel.type) && channel.parent_id === channelId)) throw new HttpError(403, 'NOTE_SCOPE');
    return channel;
  }
  async function channels(): Promise<NoteGroup[]> {
    await scope(channelId);
    const found = new Map<string, NoteGroup>();
    const active = await api(`guilds/${guildId}/threads/active`);
    for (const thread of active.threads ?? []) if (thread.parent_id === channelId && [11,12].includes(thread.type)) found.set(thread.id, { id: thread.id, name: thread.name });
    // Both public and joined-private archived threads remain selectable. Never
    // impose a date window or silently return only the first archive page.
    for (const suffix of ['threads/archived/public', 'users/@me/threads/archived/private']) {
      let before = '';
      for (let pages = 0; ; pages++) {
        if (pages >= 50) throw new HttpError(422, 'NOTE_SCAN_LIMIT');
        const data = await api(`channels/${channelId}/${suffix}?limit=100${before ? `&before=${encodeURIComponent(before)}` : ''}`);
        for (const thread of data.threads ?? []) if (thread.parent_id === channelId) found.set(thread.id, { id: thread.id, name: thread.name });
        if (!data.has_more) break;
        const last = data.threads?.at(-1);
        const next = suffix.includes('users/') ? last?.id : last?.thread_metadata?.archive_timestamp;
        if (!next || next === before) throw new HttpError(502, 'NOTE_DISCORD');
        before = next;
      }
    }
    return [...found.values()];
  }
  const message = (channel: string, id: string): Promise<SourceMessage | null> => {
    if (![channel,id].every(snowflake)) throw new HttpError(403, 'NOTE_SCOPE');
    return api(`channels/${channel}/messages/${id}`, {}, true);
  };
  async function page(channel: string, before?: string): Promise<SourceMessage[]> {
    const result = await api(`channels/${channel}/messages?limit=100${before ? `&before=${before}` : ''}`);
    if (!Array.isArray(result) || result.some(m => !snowflake(m.id) || m.channel_id !== channel)) throw new HttpError(502, 'NOTE_DISCORD');
    return result;
  }
  async function prepareChannel(channel:string) {
    const ch = await scope(channel);
    if (ch.thread_metadata?.locked) throw new HttpError(502, 'NOTE_DISCORD');
    if (ch.thread_metadata?.archived) await api(`channels/${channel}`, { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({archived:false}) });
  }
  async function publish(channel: string, note: WorkNote, files: { image: NoteImage; bytes: Uint8Array }[], id?: string): Promise<SourceMessage> {
    const payload = { content: note.body, allowed_mentions: { parse: [] }, ...(!id?{nonce:note.id.replaceAll('-','').slice(0,25),enforce_nonce:true}:{}), attachments: files.map(({image},i) => ({ id: i, filename: image.name, ...(image.description ? { description:image.description } : {}) })) };
    const form = new FormData(); form.append('payload_json', JSON.stringify(payload));
    for (const [i,{image,bytes}] of files.entries()) form.append(`files[${i}]`, new Blob([new Uint8Array(bytes)], { type:image.type }), image.name);
    const response = await fetcher(`https://discord.com/api/v10/channels/${channel}/messages${id?`/${id}`:''}`, { method: id ? 'PATCH' : 'POST', headers:{Authorization:`Bot ${token}`},body: form, redirect:'error', signal:AbortSignal.timeout(25000) });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 404 && data?.code === 10008) throw new HttpError(409,'NOTE_MISSING');
      // A definite rejection is retryable; network/5xx remains uncertain for POST.
      throw new HttpError(response.status,'NOTE_DISCORD');
    }
    if (!snowflake(data?.id)) throw new HttpError(502,'NOTE_UNCERTAIN');
    return data;
  }
  async function remove(channel: string, id: string) {
    await api(`channels/${channel}/messages/${id}`, {method:'DELETE'}, true);
  }
  return { configured, channelId, guildId, authorId, botId, scope, channels, message, page, prepareChannel, publish, remove };
}
