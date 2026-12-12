import type { Todo } from "./data.ts";
import { resolvedMemoCategory } from '../../supabase/functions/_shared/memo-category.ts';

export function resolveCategory(todo: Todo, catalog: Map<string, string>): Todo {
  const name = resolvedMemoCategory(todo, catalog);
  return name ? { ...todo, category: name } : { ...todo, category: undefined, categoryVersion: undefined };
}
