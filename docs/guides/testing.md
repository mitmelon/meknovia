# Testing

**Testing** is where you record what you **actually measured and observed**. It is the most important evidence in a project, and the one MEKNOVIA will never fill in for you.

![The testing section](../assets/screens/26-testing.webp)

## Record a test

Press **Record a test** and fill in:

| Field | Notes |
|---|---|
| **Test name** | "LED lights when the probe is dry" |
| **Procedure** | What you did |
| **Expected result** | What should happen |
| **Actual result** | What did happen (required) |
| **Outcome** | **Pass**, **fail**, **inconclusive** or **pending** |
| **Measurements** | Any number of name / value / unit rows: "A0 in air: 812" |
| **Notes** | Anything else |
| **Evidence** | Up to 10 uploaded photos or files |

Each result is saved with the project **revision** it was done on, and the time.

## Manual and simulation results are kept apart

| Source | Meaning |
|---|---|
| **manual** | You tested the real thing. This is the only kind that counts towards the evidence levels *Tested* and *Reproduced*. |
| **simulation** | Recorded from the emulator. Always saved as **inconclusive**. It counts towards *Simulated* only. |

A simulated pass is never presented as a real one. See [Simulation](simulation.md).

## Using the results

- **Verify & share** reads them: a simulation run supports *Simulated*, and a passing manual test (on top of a finished build) supports *Tested*. See [Verify and share](share.md).
- The **assistant** and **Troubleshooting** can see recent results.
- **Export** puts them in the dossier.

## Tips

- Write the expected result **before** you test, so you can't talk yourself into a pass.
- Record failures. A failed test with a clear note is more useful, to you and to anyone who forks your project, than a missing one.
- Re-run the same test after every change that could affect it, and record each time.
