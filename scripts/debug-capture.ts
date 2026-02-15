import { chromium, Cookie } from "playwright";
import path from "path";
import fs from "fs";
const cookies = JSON.parse(fs.readFileSync(path.join(process.cwd(), "cookies", "facebook.json"), "utf-8"));

async function debugCapture(pageUrl: string, limit: number = 3) {
    console.log(`Starting DEBUG capture for: ${pageUrl} (Limit: ${limit})`);

    console.log("Launching browser...");
    console.log("Launching headless browser...");
    const browser = await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    console.log("Setting up context...");
    const statePath = path.join(process.cwd(), "cookies", "state.json");
    let contextOptions: any = {
        viewport: { width: 1440, height: 1080 },
        deviceScaleFactor: 0.7,
    };

    if (fs.existsSync(statePath)) {
        console.log("Loading session from cookies/state.json...");
        contextOptions.storageState = statePath;
    }

    const context = await browser.newContext(contextOptions);

    if (!fs.existsSync(statePath)) {
        console.log("Manual cookie injection loading...");
        const mappedCookies = (cookies as any[]).map(c => ({
            ...c,
            expires: c.expirationDate || c.expiry || -1
        }));
        console.log(`Injecting ${mappedCookies.length} cookies...`);
        await context.addCookies(mappedCookies);
    }

    console.log("Creating new page...");
    const page = await context.newPage();

    try {
        console.log(`Navigating to: ${pageUrl}...`);
        await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
        console.log("Navigation successful.");

        const debugLogs: string[] = [];
        const capturedFiles: string[] = [];
        const publicPath = path.join(process.cwd(), "public");
        if (!fs.existsSync(publicPath)) fs.mkdirSync(publicPath, { recursive: true });

        let successfulCaptures = 0;
        const capturedCandidateIds = new Set<string>();
        let scrollAttempts = 0;
        const maxScrollAttempts = limit + 15;

        while (successfulCaptures < limit && scrollAttempts < maxScrollAttempts) {
            console.log(`\n--- Cycle ${scrollAttempts + 1}/${maxScrollAttempts} --- Progress: ${successfulCaptures}/${limit}`);

            const discoveryData = await page.evaluate(() => {
                const postElements = new Set<HTMLElement>();
                const messages = Array.from(document.querySelectorAll('[data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"]')) as HTMLElement[];

                messages.forEach(msg => {
                    let container: HTMLElement | null = msg.closest('[role="article"]');
                    if (!container) {
                        let parent = msg.parentElement;
                        while (parent && parent !== document.body) {
                            if (parent.querySelector('[data-ad-rendering-role="profile_name"]')) {
                                container = parent as HTMLElement;
                                break;
                            }
                            parent = parent.parentElement;
                        }
                    }
                    if (container) {
                        const isNested = container.parentElement?.closest('[role="article"]') !== null;
                        const isComment = isNested || container.querySelector('[aria-label*="Reply"], [aria-label*="ตอบกลับ"]') !== null || container.innerText.toLowerCase().includes('reply') || container.innerText.includes('ตอบกลับ');
                        if (!isComment) postElements.add(container);
                    }
                });

                return Array.from(postElements).map((el, index) => {
                    const rect = el.getBoundingClientRect();
                    const text = (el.innerText || "").trim();
                    const hasImage = el.querySelector('img') !== null;
                    const isSkeleton = el.querySelector('[data-visualcompletion="loading"]') || el.getAttribute('aria-busy') === 'true';
                    const isHeader = rect.height < 150;
                    const isTooSmall = rect.height < 350 && hasImage;

                    if (rect.height > 200 && !isSkeleton && !isHeader && !isTooSmall && (text.length > 5 || hasImage)) {
                        let id = el.getAttribute('data-capture-candidate');
                        if (!id) {
                            id = `candidate-${Date.now()}-${index}`;
                            el.setAttribute('data-capture-candidate', id);
                        }
                        return { id, status: 'valid' };
                    }
                    return { id: null, status: 'rejected' };
                });
            });

            const currentCandidates = (discoveryData as any[]).filter(c => c.status === 'valid' && !capturedCandidateIds.has(c.id));
            console.log(`  Found ${currentCandidates.length} new candidates.`);

            if (currentCandidates.length === 0) {
                await page.mouse.wheel(0, 1500);
                await page.waitForTimeout(2500);
                scrollAttempts++;
                continue;
            }

            for (const candidate of currentCandidates) {
                if (successfulCaptures >= limit) break;
                const postElement = await page.$(`[data-capture-candidate="${candidate.id}"]`);
                if (!postElement) continue;

                try {
                    await postElement.scrollIntoViewIfNeeded();
                    await page.evaluate((id) => {
                        const el = document.querySelector(`[data-capture-candidate="${id}"]`);
                        if (el) {
                            const seeMore = Array.from(el.querySelectorAll('div[role="button"]')).find(b =>
                                b.textContent?.includes('See more') || b.textContent?.includes('ดูเพิ่มเติม')
                            );
                            if (seeMore) (seeMore as HTMLElement).click();
                        }
                    }, candidate.id);

                    await page.mouse.wheel(0, 200);
                    await page.waitForTimeout(2000);

                    await page.evaluate((id) => {
                        const globals = ['[role="banner"]', '[role="navigation"]', '[role="dialog"]', 'ul.xuk3077', '[role="tablist"]', '.x1ve1bff.xvo6coq.x2lah0s'];
                        globals.forEach(s => document.querySelectorAll(s).forEach(e => (e as HTMLElement).style.display = 'none'));
                    }, candidate.id);

                    const fileName = `debug-post-${successfulCaptures + 1}.png`;
                    await postElement.screenshot({ path: path.join(publicPath, fileName) });

                    capturedCandidateIds.add(candidate.id);
                    successfulCaptures++;
                    console.log(`    Success: Captured post ${successfulCaptures}`);
                } catch (e: any) {
                    console.error(`    Error: ${e.message}`);
                }
            }

            if (successfulCaptures < limit) {
                await page.mouse.wheel(0, 1200);
                await page.waitForTimeout(2000);
                scrollAttempts++;
            }
        }

        console.log("DONE! Captured:", successfulCaptures);
    } catch (err: any) {
        console.error("DEBUG ERROR:", err);
    } finally {
        await browser.close();
    }
}

debugCapture("https://www.facebook.com/comcraft.ds", 7);
