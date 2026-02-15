import { chromium } from "playwright";
import path from "path";
import fs from "fs";

(async () => {
    const browser = await chromium.launch({ headless: false });
    const statePath = path.join(process.cwd(), "cookies", "state.json");

    const context = await browser.newContext({
        storageState: fs.existsSync(statePath) ? statePath : undefined
    });

    const page = await context.newPage();

    await page.goto("https://www.facebook.com/comcraft.ds", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(5000);

    const analysis = await page.evaluate(() => {
        const msg = document.querySelector('[data-ad-rendering-role="story_message"]');
        if (!msg) return "No story message found";

        const ancestry = [];
        let curr = msg.parentElement;
        while (curr && curr.tagName !== 'BODY') {
            ancestry.push({
                tag: curr.tagName,
                class: curr.className,
                role: curr.getAttribute('role'),
                ariaLabel: curr.getAttribute('aria-label'),
                dataPagelet: curr.getAttribute('data-pagelet')
            });
            curr = curr.parentElement;
        }
        return ancestry;
    });

    console.log(JSON.stringify(analysis, null, 2));
    await browser.close();
})();
