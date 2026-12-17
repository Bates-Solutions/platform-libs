# Changelog

## 1.0.0

First release: the event envelope, `createEmitter` (best-effort publish to SNS
with `type` and `tenant` message attributes, an EMF failure line), `createParser`
(raw or SNS-wrapped SQS bodies, unknown types and versions dropped),
`createDedup` (per-listener keys; claim, complete and release), `createRecorder`,
`defaultSnsClient` (publish timeouts), and the `event-topic` and `event-listener`
Terraform modules at tag `events-v1.0.0`.
