# Repository Guidelines

## Project Structure

Supernova is an AI-assisted game creation and play platform. The repository currently contains design documentation and a license. Read the product flows, architecture, and acceptance criteria in [design-document.md](./memory-bank/design-document.md). Read the stack and deployment choices in [tech-stack.md](./memory-bank/tech-stack.md).

The planned pnpm workspace includes a Next.js web app, a separate Node.js worker for LangGraph.js and pg-boss, and shared schemas for API payloads and game manifests. Versioned game bundles and assets belong in S3-compatible object storage. Local development will use MinIO.

## Development Commands

Application packages, test scripts, and Compose configuration are pending. These are the planned entry points once the corresponding configuration lands.

- `pnpm install` installs workspace dependencies.
- `docker compose up --build` builds and starts the local stack.
- `pnpm build` builds the workspace packages once the root build script is wired.
- `pnpm exec vitest run` runs unit and integration tests. `pnpm exec playwright test` runs browser tests.

## Coding Style and Tests

For new TypeScript, use two-space indentation, `camelCase` for functions and variables, and `PascalCase` for types and React components. Validate external payloads with shared Zod schemas. Follow each package’s formatter and linter configuration when available.

Suggested test names are `*.test.ts` for Vitest and `*.spec.ts` for Playwright. Prioritize changed behavior and failure recovery. For changes to generation or playback, verify task recovery, publish state, and that Play fetches the manifest, bundle, and assets from object storage. No numeric coverage threshold has been established.

## Commits and Pull Requests

Git history contains only `Initial commit`. Use short, descriptive subjects such as `Document game manifest validation`. In pull requests, summarize the change, link the issue if applicable, and list verification steps. Include screenshots for visible UI changes and redact credentials and signed URLs from evidence.

重要提示
写任何代码前必须完整阅读 [memory-bank/architecture.md](./memory-bank/architecture.md)。
写任何代码前必须完整阅读 [memory-bank/design-document.md](./memory-bank/design-document.md)。
每完成一个重大功能或里程碑后，必须更新 [memory-bank/architecture.md](./memory-bank/architecture.md)。
