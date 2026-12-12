import { readFileSync, writeFileSync } from 'node:fs';
import { REST, Routes } from 'discord.js';

// Intentionally separate from register-command.mjs and the daily memo bot.
const TARGET_CHANNEL = '1336524631124869182';
const WORK_NOTES_APPLICATION = '1579514102441844897';
async function main() {
  const token = process.env.DISCORD_NOTES_BOT_TOKEN;
  const guild = process.env.DISCORD_GUILD_ID;
  const channel = process.env.DISCORD_NOTES_CHANNEL_ID;
  const application = process.env.DISCORD_NOTES_APPLICATION_ID;
  if (!token || !/^\d{17,20}$/.test(guild ?? '') || channel !== TARGET_CHANNEL || application !== WORK_NOTES_APPLICATION) throw Error('Check the dedicated Levi settings');
  const rest = new REST({ version: '10' }).setToken(token);
  const app = await rest.get(Routes.currentApplication());
  if (app.id !== WORK_NOTES_APPLICATION || !/^[a-f\d]{64}$/i.test(app.verify_key)) throw Error('The token is not for Levi');
  if (process.argv.includes('--prepare')) {
    writeFileSync('.env.discord-notes-command.local', `DISCORD_NOTES_APPLICATION_ID=${app.id}\nDISCORD_NOTES_APPLICATION_PUBLIC_KEY=${app.verify_key}\n`, { mode: 0o600 });
    console.log('Saved Jyoan verification settings.'); return;
  }
  if (process.argv.includes('--invite')) {
    // No server-wide elevated permissions. Grant only the target channel later.
    console.log(`https://discord.com/oauth2/authorize?${new URLSearchParams({client_id:app.id,scope:'bot applications.commands',permissions:'0',guild_id:guild,disable_guild_select:'true',integration_type:'0'})}`); return;
  }
  const target = await rest.get(Routes.channel(channel));
  if (target.id !== TARGET_CHANNEL || target.guild_id !== guild || target.name !== '임시노트-진건희' || target.type !== 0) throw Error('Unexpected target channel');
  const own = await rest.get(Routes.user('@me'));
  if (own.id !== app.id || !own.bot) throw Error('Unexpected bot identity');
  if (process.argv.includes('--check')) {
    const messages = await rest.get(Routes.channelMessages(channel), { query: new URLSearchParams({limit:'1'}) });
    console.log(JSON.stringify({bot:own.username,channel:target.name,avatarSet:Boolean(own.avatar),historyReadable:Array.isArray(messages)})); return;
  }
  if (process.argv.includes('--avatar')) {
    const bytes = readFileSync(new URL('./assets/work-notes-avatar.png',import.meta.url));
    await rest.patch(Routes.user('@me'), {body:{avatar:`data:image/png;base64,${bytes.toString('base64')}`}});
    console.log('Saved Jyoan avatar.'); return;
  }
  if (!process.argv.includes('--register')) throw Error('Use --prepare, --invite, --check, --avatar or --register');
  const origin = new URL(process.env.SUPABASE_URL);
  if (origin.protocol !== 'https:' || !origin.hostname.endsWith('.supabase.co')) throw Error('Invalid Supabase URL');
  const endpoint = `${origin.origin}/functions/v1/work-note-command`;
  await rest.patch(Routes.currentApplication(), {body:{interactions_endpoint_url:endpoint}});
  const existing = await rest.get(Routes.applicationGuildCommands(app.id,guild));
  const commands = [];
  for (const [name,description] of [['save','임시노트 자료를 골라 서사시에 연동합니다.'],['edit','연동된 작업 메모를 선택해 수정합니다.'],['trash','작업 메모를 골라 확인 후 양쪽에서 삭제합니다.']]) {
    const body = {name,description,type:1,default_member_permissions:'0',dm_permission:false,options:[{type:3,name:'query',description:'글 내용·파일 이름으로 찾기 (선택)',required:false,max_length:100}]};
    const old = existing.find(c=>c.name===name);
    const saved = old ? await rest.patch(Routes.applicationGuildCommand(app.id,guild,old.id),{body}) : await rest.post(Routes.applicationGuildCommands(app.id,guild),{body});
    commands.push(saved.name);
  }
  const updated = await rest.get(Routes.currentApplication());
  console.log(JSON.stringify({bot:own.username,channel:target.name,commands,endpointVerified:updated.interactions_endpoint_url===endpoint}));
}
main().catch(error=>{console.error(`Jyoan setup failed (${Number.isInteger(error.status)?error.status:'check dedicated bot settings'}).`);process.exitCode=1;});
