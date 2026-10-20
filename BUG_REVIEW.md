# Bug review — October 20, 2026

This review combines repository-wide automated checks with manual inspection of capture, import, navigation, persistence, Calendar recovery, account handling, and server request paths. It does not certify every possible execution path or third-party dependency as bug-free.

## Confirmed issues fixed

| Issue                                                                                                                            | Result of the fix                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Concurrent captures overwrote analytics records, duplicate history, Recent entries, and learned categories.                      | Writes in each capture store run sequentially, including removals and cleanup.                                                  |
| Concurrent Calendar saves and Undo overwrote Undo authorization records.                                                         | Updates use the latest stored records and preserve unrelated events and calendars.                                              |
| Concurrent usage reports could generate multiple install IDs or lose feature flags.                                              | Reports share a queue and retain cumulative feature flags.                                                                      |
| A usage ping completing after opt-out recreated the deleted anonymous ID.                                                        | Revision checks prevent stale requests from restoring state after deletion.                                                     |
| Repeated popup form submissions could save the same event more than once.                                                        | A submission guard covers keyboard and programmatic form submissions; input stays read-only while saving.                       |
| Slow OCR or an older review could replace a newer text review.                                                                   | Review revisions prevent stale results and close callbacks from changing the current review.                                    |
| Closing an imported or recovered event left the desktop result area blank.                                                       | Closing restores the placeholder or the previous syllabus review. The mobile empty-state layout remains compact.                |
| Duration preferences could move syllabus deadlines or overwrite fixed end times.                                                 | Only parser-assumed durations receive locale defaults; exact page metadata and explicit multi-day spans retain their end times. |
| Failed PDF page reads, rendering, or OCR left the PDF worker allocated.                                                          | Worker cleanup runs in a finally block.                                                                                         |
| Invalid numeric HTML entities could interrupt structured event extraction. Impossible schema dates and times were also accepted. | Entity decoding checks Unicode bounds, and schema parsing validates days, clock times, and offsets.                             |
| Arrow navigation in Add event could also scroll the page.                                                                        | Tab arrow keys prevent native scrolling and focus without scrolling.                                                            |
| Browser trace files could make lint and formatting checks fail.                                                                  | Generated browser reports and traces are excluded from source checks.                                                           |

The earlier navigation fixes remain in place: page/view switches start at the top, rapid switches cancel overlapping transitions, and scrollbar changes do not shift the layout sideways. Back/Forward regression expectations now match the requested top-of-page behavior.

## Validation

- `npm run check`: lint, formatting, type checks, 537 unit tests, and dependency license checks passed.
- Full desktop/mobile browser suite: 130 passed, 8 expected skips. The skips cover viewport-specific checks and optional OCR runs; all four OCR languages were verified separately.
- `npm run accuracy`: all 221 assertions across 45 tuning samples passed.
- Additional unit-suite runs passed in `America/New_York` and `Pacific/Kiritimati`.
- Real OCR tests passed for English, Spanish, French, and German, including model downloads and integrity checks.
- The entrance-animation regression passed 20 repeated desktop/mobile runs after replacing a fixed delay with an event-based wait.

## Verification limits

Browser product tests use stand-ins for Chrome APIs, authentication, server responses, and Calendar writes. Real Google consent, production Calendar mutations, and deployed Cloudflare configuration still require checks with a real account/environment. Vendored and generated code is excluded from first-party lint; parser-copy consistency and real OCR behavior have separate checks.
