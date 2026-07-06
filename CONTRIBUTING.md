# Contributing

## Node version

This project pins its Node version in [`.nvmrc`](.nvmrc). Run `nvm use` to switch:

```bash
nvm use        # or `nvm install` if you don't have it yet
```

CI reads the same file (`node-version-file: .nvmrc`), so local and CI stay in sync.

## Commit messages

Commits follow the [Conventional Commits](https://www.conventionalcommits.org/) spec,
enforced by [commitlint](https://commitlint.js.org/) via a Husky `commit-msg` hook.

Format:

```
<type>(<optional scope>): <subject>
```

Examples:

```
feat(search): add hotel price filter
fix: correct sort order on results page
test: add spec for empty search state
chore: bump playwright to 1.61
```

Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`,
`build`, `ci`, `chore`, `revert`.

Rules of thumb:

- Subject in the imperative mood ("add", not "added").
- No trailing period; keep the subject concise.
- Use the body (after a blank line) for the *why* when it isn't obvious.

Commits that don't match are rejected by the hook. The hook is installed
automatically on `npm install` (via the `prepare` script).
