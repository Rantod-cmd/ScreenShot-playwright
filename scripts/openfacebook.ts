import { chromium } from "playwright";
import path from "path";
import fs from "fs";

async function openFacebook() {
    const statePath = path.join(process.cwd(), "cookies", "state.json");
    const isHeadless = process.argv.includes("--headless");
    const logPath = path.join(process.cwd(), "debug-log.txt");

    const log = (msg: string) => {
        console.log(msg);
        fs.appendFileSync(logPath, msg + "\n");
    };

    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);
    log(`Starting Facebook check (headless: ${isHeadless})...`);

    let browser;
    try {
        browser = await chromium.launch({
            headless: isHeadless,
            args: ["--no-sandbox", "--disable-setuid-sandbox"]
        });
        log("Browser launched successfully.");
    } catch (err: any) {
        log(`CRITICAL: Failed to launch browser: ${err.message}`);
        process.exit(1);
    }

    try {
        let contextOptions: any = {
            viewport: { width: 1280, height: 800 }
        };

        if (fs.existsSync(statePath)) {
            log("Loading session from cookies/state.json...");
            contextOptions.storageState = statePath;
        }

        const context = await browser.newContext(contextOptions);
        log("Context created.");
        const page = await context.newPage();
        log("Page created.");

        log("Navigating to Facebook...");
        await page.goto("https://www.facebook.com", { waitUntil: "domcontentloaded", timeout: 30000 });

        const title = await page.title();
        log(`Successfully reached Facebook! Page title: ${title}`);

        if (isHeadless) {
            log("Headless mode: closing browser.");
            await browser.close();
        } else {
            log("Browser is open. Waiting...");
            await new Promise(() => { });
        }
    } catch (err: any) {
        log(`Navigation/Context error: ${err.message}`);
        await browser.close();
        process.exit(1);
    }
}

openFacebook().catch((err) => {
    fs.appendFileSync(path.join(process.cwd(), "debug-log.txt"), `Unexpected: ${err.message}\n`);
    process.exit(1);
});
