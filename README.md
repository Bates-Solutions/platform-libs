# platform-libs

Libraries shared by Bates Solutions projects (get-mickled and sidepodder so
far). Private: AWS only, never published outside GitHub Packages.

| Piece                                                  | What it is                                                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@bates-solutions/events`](packages/events)           | Platform events: the envelope, a typed `emit()` and parser over a project's own catalog, dedup, a test recorder, the publish-failure metric |
| [`terraform/event-topic`](terraform/event-topic)       | The events topic and its publisher-scoped policy                                                                                            |
| [`terraform/event-listener`](terraform/event-listener) | One listener: queue, dead-letter queue, filtered subscription, alarm, and optionally the Lambda's event source and grant                    |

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

### npm

The package is on GitHub Packages. In the project's `.npmrc`:

```
@bates-solutions:registry=https://npm.pkg.github.com
```

and `"@bates-solutions/events": "1.0.0"` in `package.json`, with
`@aws-sdk/client-sns` (the one peer dependency, 3.521.0 or later) at the project's own pin. The
build is ESM and CommonJS: `main` and `types` point at the CommonJS build, so
jest specs compiled to CommonJS load it with no `moduleNameMapper` entry.

### Terraform

Modules are referenced by the same tag as the package version:

```hcl
module "platform_events_topic" {
  source              = "git::https://github.com/Bates-Solutions/platform-libs.git//terraform/event-topic?ref=events-v1.0.0"
  name                = "${var.project}-${var.env}-platform-events"
  publisher_role_arns = [aws_iam_role.lambda_exec.arn]
}
```

Bump the `?ref=` by hand in the same PR as the package version (Dependabot
bumps npm packages but not Terraform git refs), so the two never drift.

### Access

Each consuming repo has its own read-only token, belonging to a machine user
whose only access is read on this repo. One token covers all three uses, over
HTTPS:

- `npm ci`: setup-node's `registry-url` and `NODE_AUTH_TOKEN`.
- `terraform init`: before init,
  `git config --global url."https://x-access-token:${TOKEN}@github.com/Bates-Solutions/platform-libs".insteadOf "https://github.com/Bates-Solutions/platform-libs"`.
- Dependabot's npm registry entry.

Store it as both an Actions secret and a Dependabot secret in the consuming
repo, and in each dev machine's user `~/.npmrc` and git credentials. Never
check a token in.

## Developing

```sh
npm ci
npm run check            # format, lint, typecheck, build, dual-build check, tests
cd terraform/event-listener && terraform init -backend=false && terraform test
```

The Terraform tests run against a mocked AWS provider: no credentials, nothing
created.

## Releasing

Each package has its own version and tag, `<name>-v<version>`. Bump the
version and its CHANGELOG entry in a PR. Once it merges, tag the merge commit:

```sh
git tag events-v1.0.1 origin/main && git push origin events-v1.0.1
```

The Publish workflow checks the tag matches the package version and is on
main, runs the checks and publishes. A published version is never replaced; a
fix ships as the next version. A breaking change is a major bump and an
upgrade PR in each consuming repo.
