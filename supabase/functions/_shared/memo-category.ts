type CategorizedMemo = { category?: string; categoryVersion?: string };

// Older clients stored this synthetic label. Missing categories stay unnamed.
export function memoCategory(memo: CategorizedMemo): string {
  const name = memo.category?.trim() ?? '';
  return name === '미분류' ? '' : name;
}

export function resolvedMemoCategory(memo: CategorizedMemo, catalog: ReadonlyMap<string, string>): string {
  const name = memoCategory(memo);
  return name && catalog.get(name) === (memo.categoryVersion ?? 'legacy') ? name : '';
}
