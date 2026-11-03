const { test, expect } = require("./fixtures");

test("cancelled browser navigation transitions do not cause uncaught rejections", async ({ page }) => {
  for (const path of ["/site/privacy.html", "/src/personal/personal.html"]) {
    await page.goto(path);
    const rejected = await page.evaluate(async () => {
      const failures = [];
      const track = (event) => failures.push(String(event.reason));
      window.addEventListener("unhandledrejection", track);
      for (const name of ["pageswap", "pagereveal"]) {
        const event = new Event(name);
        Object.defineProperty(event, "viewTransition", {
          value: {
            ready: Promise.reject(new DOMException("ViewTransition opt-in disabled", "InvalidStateError")),
            finished: Promise.resolve(),
          },
        });
        window.dispatchEvent(event);
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
      window.removeEventListener("unhandledrejection", track);
      return failures;
    });
    expect(rejected).toEqual([]);
  }
});
