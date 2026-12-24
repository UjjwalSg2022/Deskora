# 2. TypeScript 6.0 instead of 7

**Decision:** the repository pins TypeScript to `~6.0`, and Dependabot ignores newer versions.

**Why:** typescript-eslint 8 accepts TypeScript versions below 6.1 only, and we rely on its type-aware rules.

**Review:** move to 7 when typescript-eslint supports it.
