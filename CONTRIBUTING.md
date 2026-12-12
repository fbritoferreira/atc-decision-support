# Contributing

This is a research prototype maintained by one person. Contributions, bug
reports and disagreement with a detector's doctrine are all welcome.

## Reporting a problem

Open an issue at <https://github.com/fbritoferreira/atc-decision-support/issues>.
The most useful reports name a scenario from the picker, or give a traffic
picture, and say what the system raised and what you expected instead. If the
disagreement is with a rule, cite the paragraph of FAA JO 7110.65 or the other
source you are reading it against.

This software is not certified and must not be used for operational air traffic
control. Reports are handled as research defects, not as safety occurrences.

## Proposing a change

1. Open an issue first for anything larger than a small fix, so the approach
   can be agreed before the work is done.
2. Fork the repository and branch from `main`.
3. Run the checks CI runs:

   ```bash
   pnpm install
   pnpm typecheck
   pnpm typecheck:functions
   pnpm test
   pnpm build
   ```

4. Open a pull request that says what changed and why.

## What a change to a detector needs

- **Detectors stay pure.** A detector is a function from `SimState` to
  `Alert[]`. No clock, no network, no shared mutable state.
- **A doctrine needs a source.** A new or changed rule cites the published
  document it implements.
- **A test that would fail without the change.** Scenario tests live in
  `src/sim/sim.test.ts`.
- **Negative controls stay quiet.** The eleven negative-control scenarios must
  still raise no critical alert.
- **Regenerate derived files.** If a scenario changed, run
  `./node_modules/.bin/tsx scripts/export-bluesky-scn.mjs`.

## Support

Questions go in the issue tracker. There is no guaranteed response time. This
project is maintained in the author's own time.

## Licence

By contributing you agree that your contribution is licensed under the
Apache License 2.0, the licence of this repository.
