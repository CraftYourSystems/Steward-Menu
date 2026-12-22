# Visual regression tests

`pnpm test:visual` takes screenshots of the customer application in Chromium and compares them with the committed images in `e2e/visual/__screenshots__/<viewport>/`. It runs a production build against the mock API. Any difference fails.

**The images are a record, not an approval.** The first set shows the UI as it was before the redesign (December 2026), known problems included. A passing run means "nothing changed", never "this looks right".

## What is covered

| Project            | Size      | Input |
| ------------------ | --------- | ----- |
| `phone`            | 390×844   | touch |
| `tablet-portrait`  | 768×1024  | touch |
| `tablet-landscape` | 1024×768  | touch |
| `desktop`          | 1440×900  | mouse |
| `desktop-large`    | 1920×1080 | mouse |

Menu, cart, details, checkout (online and Cash), payment return and order status, plus empty, loading, disabled, error and unavailable states. The list is in `e2e/visual/customer.spec.ts`.

Known problems that the first images show on purpose:

- Wide screens show a narrow centred column.
- Some touch targets are small.

## Run it

Text renders differently on every system, so the tests run only in the Playwright image that CI uses. The configuration refuses to start anywhere else. With Docker running, from the repository root (Bash or PowerShell):

```bash
docker run --rm --ipc=host -v "${PWD}:/repo" mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27 bash /repo/e2e/visual/run-in-image.sh
```

It tests your **last commit**, not uncommitted changes. Playwright options go at the end, for example `--project=phone` or `-g kitchen`.

## When it fails

In CI, download the `visual-regression` artifact of the failed job. Locally, use `playwright-report/`. Open `index.html`: each failure shows the expected image, the actual one and the difference.

- **You did not intend the change:** fix the code. Never update the images to make a run pass.
- **You intended it:** update the images, as below.
- **It fails only sometimes:** find what moves (time, data, an animation) and fix it in the test. Do not add a retry, a mask or a higher tolerance.

## Update the images

1. Commit the UI change.
2. Run the command above with `--update-snapshots` at the end. It rewrites only the images that differ.
3. Look at **every** changed image, at every size. `git status` lists them.
4. Commit them with the change that caused them, and say in the pull request what changed and why. GitHub shows old and new side by side.

If you remove or rename a screenshot, delete its old files in each viewport folder; Playwright leaves them.

CI never writes images. A new screenshot without a committed image fails.

## Add a screen

Assert the heading **and** the data that prove the right screen rendered, then call `capture(page, 'name')`. It waits for loading to end and checks that fonts and images arrived. Add `fullPage: true` when content continues below the first screen.

## What keeps it stable

- The browser and the mock API both stop at one instant (`e2e/visual/now.ts`), in the `Asia/Kolkata` time zone.
- Animations are finished or stopped, and the text cursor is hidden.
- A `-full` image is taken in a window as tall as the page. Playwright's own `fullPage` option shifts the scroll position on every capture, which moves sticky elements.
- No pixel may differ. The colour threshold is 0.02 (Playwright's default, 0.2, misses small token changes).
- Nothing is masked. One value is replaced in the API response: the token number, which the mock counts up across all tests.

## Update Playwright

The image and `@playwright/test` must have the same version. Change both in one pull request: `package.json`, the image in `.github/workflows/ci.yml`, and the command above. Then update the images; a new Chromium usually changes some text by a few pixels.
