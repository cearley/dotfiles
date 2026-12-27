// The shared hook-result shape: 'deny' blocks the tool call outright, 'ask'
// surfaces a warning but lets it through. Lives in its own file, not in
// managed-path.ts (where it originated), since register.ts and
// managed-path.ts both need it and profile-scope.ts's own ScopeVerdict (an
// intentionally narrower, ask-only sibling) is structurally compatible with
// it -- a shared leaf avoids a circular import between the two.
export type Verdict = { decision: 'deny' | 'ask'; reason: string };
