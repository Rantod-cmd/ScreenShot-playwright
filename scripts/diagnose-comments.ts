import { chromium } from "playwright";
import fs from "fs";
import path from "path";

async function run() {
    const url = "https://www.facebook.com/share/p/1DTFFhFGZH/";
    const browser = await chromium.launch({ headless: true });

    const cookiesPath = path.join(process.cwd(), "cookies", "facebook.json");
    const statePath = path.join(process.cwd(), "cookies", "state.json");

    const context = await browser.newContext({
        storageState: fs.existsSync(statePath) ? statePath : undefined,
    });

    if (!fs.existsSync(statePath) && fs.existsSync(cookiesPath)) {
        const cookies = JSON.parse(fs.readFileSync(cookiesPath, "utf-8"));
        await context.addCookies(cookies.map((c: any) => ({
            ...c,
            sameSite: "Lax"
        })));
    }

    const page = await context.newPage();
    console.log(`Navigating to ${url}...`);
    await page.goto(url, { waitUntil: "networkidle" });

    // Wait for comments a bit
    await page.waitForTimeout(5000);

    const data = await page.evaluate(() => {
        const articles = Array.from(document.querySelectorAll('[role="article"]'));
        const storyMessages = Array.from(document.querySelectorAll('[data-ad-rendering-role="story_message"]'));

        const possibleComments = Array.from(document.querySelectorAll('div')).filter(div => {
            const label = div.getAttribute('aria-label') || '';
            return label.toLowerCase().includes('comment') || label.includes('ความคิดเห็น');
        });

        return {
            articles: articles.length,
            storyMessages: storyMessages.length,
            possibleComments: possibleComments.length,
            sampleTags: Array.from(document.querySelectorAll('*')).slice(0, 500).map(el => ({
                tag: el.tagName,
                role: el.getAttribute('role'),
                label: el.getAttribute('aria-label'),
                classes: el.className
            })).filter(x => x.role || x.label)
        };
    });

    console.log("Diagnostic Data:", JSON.stringify(data, null, 2));

    await page.screenshot({ path: "public/comment-diagnose.png" });
    await browser.close();
}

run();
