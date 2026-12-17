# @bates-solutions/platform-events

Platform events over SNS and SQS, generic over a project's own event catalog.
See the [repo README](../../README.md) for the design; this page is the API.

## The catalog

The project declares its payload types and a catalog with each type's version
and when it fires:

```ts
// src/shared/platform-events.ts
import { createEmitter, createParser, type Catalog } from '@bates-solutions/platform-events';

export interface PlatformEventData {
  'market.added': { marketId: string };
  'testimonial.approved': { testimonialId: string; source: 'tenant' | 'customer' };
}

export const PLATFORM_EVENTS: Catalog<PlatformEventData> = {
  'market.added': { version: 1, description: 'A market became publicly listed' },
  'testimonial.approved': {
    version: 1,
    description: 'A testimonial was approved for the first time',
  },
};

export const { emit } = createEmitter<PlatformEventData>({
  catalog: PLATFORM_EVENTS,
  topicArn: () => process.env.PLATFORM_EVENTS_TOPIC_ARN,
  source: () => lambdaSource(), // the project decides how components are named
});

export const parsePlatformEvents = createParser<PlatformEventData>({ catalog: PLATFORM_EVENTS });
```

A type missing from the catalog, an unknown type at a call site or a payload of
the wrong shape fails to compile.

## Emitting

```ts
await emit(
  tenant,
  'testimonial.approved',
  { kind: 'testimonial', id },
  { testimonialId: id, source: 'customer' },
  {
    id: `testimonial.approved#${id}`, // deterministic: a re-approval is a duplicate
    actor: { kind: 'admin', sub }, // an identity provider subject, never an email
  }
);
```

`emit()` resolves when the publish is done or has failed; it never rejects.

| Option                                | Default                                    |                                                                                                                                                                                           |
| ------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `topicArn()`                          |                                            | Read on every emit. Unset: nothing is published, and a warning is logged once                                                                                                             |
| `source()`                            |                                            | Read on every emit, since one bundle can serve many functions                                                                                                                             |
| `publish`                             | SNS, through `snsClient`                   | Replace with a recorder in tests                                                                                                                                                          |
| `snsClient`                           | `defaultSnsClient()`, built on first use   | 1s to connect, 2s with no response, two attempts, so a stalled publish can't hold the caller. `defaultSnsClient(config)` merges your config over these, `requestHandler` options included |
| `metricNamespace`                     | `PlatformEvents`                           | Namespace of the `PlatformEventEmitFailed` metric                                                                                                                                         |
| `logger`, `writeLine`, `now`, `newId` | `console`, stdout, the clock, `randomUUID` | For tests                                                                                                                                                                                 |

Per call, `opts.id` (default a uuid), `opts.occurredAt` (default now) and
`opts.actor`.

## Listening

```ts
import type { SQSBatchResponse, SQSEvent } from 'aws-lambda';

const once = createDedup<AnyPlatformEvent<PlatformEventData>>({
  key: (e) => `social-drafter#${e.id}`, // per listener: a shared claims table must not collide
  claim: (key) => claimInDynamo(key), // conditional put: true if unheld, or held, not done and expired
  complete: (key) => markDoneInDynamo(key),
  release: (key) => releaseInDynamo(key),
});

export async function handler(event: SQSEvent): Promise<SQSBatchResponse> {
  const failures: { itemIdentifier: string }[] = [];
  for (const { messageId, event: e } of parsePlatformEvents(event)) {
    try {
      await once(e, async () => {
        switch (e.type) {
          case 'market.added':
            return draftMarketPost(e.tenant, e.data.marketId);
          case 'testimonial.approved':
            return draftTestimonialPost(e.tenant, e.data.testimonialId);
        }
      });
    } catch {
      failures.push({ itemIdentifier: messageId });
    }
  }
  return { batchItemFailures: failures };
}
```

With `complete`, a claim lasts until `complete`, `release` or its expiry.
Make the expiry longer than the function's timeout, so a duplicate delivered
while the handler runs finds the key held, and shorter than the queue's
visibility timeout, so the redelivery of a handler that crashed or timed out
(which releases nothing) can claim it again. With the visibility at six
times the function timeout, as the listener module advises, twice the
function timeout fits. The module's default is a fixed 180s, right for a 30s
function: set `visibility_timeout_seconds` for a longer one. A completed key never expires within the queue's retention. A
failed `complete` is logged, not thrown, since the work is done.

Without `complete`, the claim is the done marker: it must not expire, and an
event whose handler crashed is not handled again.

The parser drops, with a log line, a record that isn't an envelope or whose
type or version the catalog doesn't know. It reads the type from the body, so
messages sent to the queue directly (skipping the filter) parse the same.

## Testing

```ts
const recorder = createRecorder<PlatformEventData>();
const { emit } = createEmitter({
  catalog: PLATFORM_EVENTS,
  topicArn: () => 'arn',
  source: () => 'test',
  publish: recorder.publish,
});
// ... exercise the code ...
expect(recorder.ofType('market.added')).toHaveLength(1);
recorder.failNext(); // the next publish rejects, to test that the caller still succeeds
```

## The failure metric

A failed publish writes this to stdout, which Lambda turns into a metric with
no `cloudwatch:PutMetricData` grant:

```json
{
  "_aws": {
    "Timestamp": 0,
    "CloudWatchMetrics": [
      {
        "Namespace": "PlatformEvents",
        "Dimensions": [["source"]],
        "Metrics": [{ "Name": "PlatformEventEmitFailed", "Unit": "Count" }]
      }
    ]
  },
  "source": "admin-markets",
  "eventType": "market.added",
  "PlatformEventEmitFailed": 1
}
```

Alarm on `PlatformEventEmitFailed` with `treat_missing_data = "notBreaching"`.
