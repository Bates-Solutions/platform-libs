# platform-libs

Libraries shared by Bates Solutions projects, published to
[JSR](https://jsr.io/@bates-solutions) under the MIT licence. AWS only.

| Piece                                                          | What it is                                                                                                                                  |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@bates-solutions/platform-events`](packages/platform-events) | Platform events: the envelope, a typed `emit()` and parser over a project's own catalog, dedup, a test recorder, the publish-failure metric |
| [`terraform/event-topic`](terraform/event-topic)               | The events topic and its publisher-scoped policy                                                                                            |
| [`terraform/event-listener`](terraform/event-listener)         | One listener: queue, dead-letter queue, filtered subscription, alarm, and optionally the Lambda's event source and grant                    |

## The rule that keeps it shared

Nothing here imports from a project or knows its tables, key shapes, tenant
model or resource names. Anything project-specific is passed in: the event
catalog, the topic ARN, how the emitting component is named, the resource
names given to the modules. Each project keeps its catalog, its `emit()` call
sites, its publish grants and its listeners.

## Platform events in one page

A component that does something worth knowing about says so in one line, after
its write succeeds:

```ts
await emit(tenant, 'market.added', { kind: 'market', id: marketId }, { marketId });
```

`emit()` publishes an envelope to one SNS topic per environment, with `type`
and `tenant` as message attributes. Each listener owns an SQS queue subscribed
to the topic with a filter on `type` (exact names, or prefixes such as
`market.`), so it receives only what it asked for and emitters never change.

- **Best-effort.** `emit()` never throws into the caller. A failed publish
  writes one CloudWatch Embedded Metric Format line counting
  `PlatformEventEmitFailed` (dimension `source`); alarm on it. A listener that
  needs every event wants an outbox, not this.
- **At least once.** SNS and SQS can deliver twice. Every event has an `id`;
  listeners de-duplicate on it (`createDedup`). An emitter that can fire twice
  for the same fact passes a deterministic id.
- **Ids, not records.** `data` is small and typed. A listener reads current
  facts when it acts. No personal data goes in an event.
- **Versions.** Each type has a `version` in the catalog. A breaking change to
  `data` is a new version, emitted alongside the old until listeners move;
  listeners drop versions they don't know.

Adding an event type is a catalog entry plus the `emit()` call. Adding a
listener is one `event-listener` module block plus its Lambda.

## Using it from a project

### Package

From Node, through JSR's npm registry. In the project's `.npmrc`:

```
@jsr:registry=https://npm.jsr.io
```

and in `package.json`:

```json
"@bates-solutions/platform-events": "npm:@jsr/bates-solutions__platform-events@^1.0.0"
```

JSR drops peer dependencies and publishes the dev dependency range instead, so
`@aws-sdk/client-sns` arrives as an ordinary dependency, `^3.521.0`. Pin the
project's own `@aws-sdk/client-sns` inside that range and npm installs one
copy, so an `SNSClient` the project builds is the one the emitter expects. Deno and Bun take `jsr:@bates-solutions/platform-events` directly.

The package is ESM only. A project whose jest specs compile to CommonJS maps
the import to the package's ESM entry with a `moduleNameMapper` entry and lets
its transform compile that file: the npm alias installs it at
`node_modules/@bates-solutions/platform-events`, so the `transformIgnorePatterns`
exception is for `@bates-solutions/platform-events`, not `@jsr/`.

### Terraform

Modules are referenced by the same tag as the package version:

```hcl
module "platform_events_topic" {
  source              = "git::https://github.com/Bates-Solutions/platform-libs.git//terraform/event-topic?ref=platform-events-v1.0.0"
  name                = "${var.project}-${var.env}-platform-events"
  publisher_role_arns = [aws_iam_role.lambda_exec.arn]
}
```

Bump the `?ref=` by hand in the same PR as the package version (Dependabot
bumps npm packages but not Terraform git refs), so the two never drift. The
repo is public, so neither needs a token.

## Developing

```sh
npm ci
npm run check            # format, lint, typecheck, build, tests, release script tests
(cd packages/platform-events && npx jsr publish --dry-run --allow-dirty)
cd terraform/event-listener && terraform init -backend=false && terraform test
```

The Terraform tests run against a mocked AWS provider: no credentials, nothing
created.

## Releasing

[release-please](https://github.com/googleapis/release-please) does it, from
the commit messages on main; never bump a version or push a tag by hand.

- Commits follow Conventional Commits (`feat(events): ...`, `fix(events): ...`).
  A `feat` is a minor release, a `fix` a patch, a `!` or `BREAKING CHANGE:` a
  major.
- PRs merge with a merge commit (squash and rebase merges are off: a squash
  takes the untyped PR title and loses the commits' types), and **PR titles carry no Conventional Commit
  type**: the merge commit's body is the PR title, release-please reads it like
  a commit, and a typed title lists each change twice.
- release-please keeps one release PR open that bumps each changed package's
  `package.json`, `jsr.json` and `CHANGELOG.md`. Merging it tags each package
  `<name>-v<version>` and the Release workflow publishes it to JSR over GitHub
  OIDC, with provenance. No token is involved.

A published version is never replaced; a fix ships as the next version. A
breaking change is a major bump and an upgrade PR in each consuming repo. See
the header of `.github/workflows/release.yml` for the one-off setup and for
recovering a failed publish.
