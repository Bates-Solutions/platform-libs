/** The CloudWatch metric a failed publish counts against. */
export const EMIT_FAILED_METRIC = 'PlatformEventEmitFailed';

/** Writes one line to stdout. Replaceable in tests. */
export type WriteLine = (line: string) => void;

/** Raw stdout, with no console prefix, so CloudWatch reads the line as EMF. */
export const stdoutLine: WriteLine = (line) => {
  process.stdout.write(`${line}\n`);
};

/**
 * One CloudWatch Embedded Metric Format line counting a failed publish, with
 * the dimension `source`. Lambda turns the line into a metric, so the emitting
 * function needs no `cloudwatch:PutMetricData` grant.
 */
export function emitFailedMetricLine(
  namespace: string,
  source: string,
  type: string,
  now: Date
): string {
  return JSON.stringify({
    _aws: {
      Timestamp: now.getTime(),
      CloudWatchMetrics: [
        {
          Namespace: namespace,
          Dimensions: [['source']],
          Metrics: [{ Name: EMIT_FAILED_METRIC, Unit: 'Count' }],
        },
      ],
    },
    source,
    eventType: type,
    [EMIT_FAILED_METRIC]: 1,
  });
}
