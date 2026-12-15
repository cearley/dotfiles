import type { Register } from 'claude-code';
import { registerAccessGuards } from './adapters/access-guards';
import { registerHomePane } from './adapters/home-pane';
import { registerPromptHooks } from './adapters/prompt-hooks';
import { registerSessionLifecycle } from './adapters/session-lifecycle';

// Entry point. Hooks are always registered (register gets no `$`); the role
// is decided at session.start, or lazily by the first hook that needs it:
// after /clear a fresh module instance can run with no session.start. Pure
// rules live in domain/, engine-orchestrated state (role, manifest policy,
// the pane poll, etc.) in services/, rendering in ui/; each adapters/*
// module wires one area's hooks to them.
export const register: Register = (on) => {
  registerSessionLifecycle(on);
  registerHomePane(on);
  registerAccessGuards(on);
  registerPromptHooks(on);
};
