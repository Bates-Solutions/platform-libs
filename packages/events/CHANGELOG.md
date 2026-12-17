# Changelog

## 1.0.0

Published only to a private GitHub Packages registry, since removed. 1.1.0 is
the first release on JSR, and is ESM only: the CommonJS build is gone. No
project ever installed 1.0.0, so it ships as a minor.

First release: the event envelope, `createEmitter` (best-effort publish to SNS
with `type` and `tenant` message attributes, an EMF failure line), `createParser`
(raw or SNS-wrapped SQS bodies, unknown types and versions dropped),
`createDedup` (per-listener keys; claim, complete and release), `createRecorder`,
`defaultSnsClient` (publish timeouts), and the `event-topic` and `event-listener`
Terraform modules at tag `events-v1.0.0`.
