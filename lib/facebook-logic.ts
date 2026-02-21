import { Page } from "playwright";
import path from "path";

export interface CapturedPost {
    key: string;
    screenshotPath: string;
    permalink: string;
}

export interface CapturedComment {
    key: string;
    screenshotPath: string;
}

/**
 * Captures posts from a Facebook Page/Feed URL.
 * Extracted from capture/route.ts
 */
export async function captureFacebookPosts(
    page: Page,
    limit: number = 3
): Promise<CapturedPost[]> {
    const capturedPosts: CapturedPost[] = [];
    const capturedKeys = new Set<string>();
    let safetyScroll = 0;
    const MAX_SAFETY_SCROLL = limit * 8;

    // Hide global distractions
    await page.evaluate(() => {
        const globalToHide = [
            '[role="banner"]', '[role="navigation"]', '[role="complementary"]', '#pagelet_bluebar',
            'div[aria-label="Stories"]', 'ul.xuk3077', '[role="tablist"]', '.x1ve1bff.xvo6coq.x2lah0s'
        ];
        globalToHide.forEach(s => {
            document.querySelectorAll(s).forEach(el => (el as HTMLElement).style.display = 'none');
        });
    }).catch(() => { });

    while (capturedPosts.length < limit && safetyScroll < MAX_SAFETY_SCROLL) {
        console.log(`[CORE] Post Cycle: ${capturedPosts.length}/${limit} (Scroll: ${safetyScroll})`);

        // Kill popups (Sync with project standard)
        await page.evaluate(() => {
            const annoyingSelectors = [
                'div[role="dialog"]', 'div[aria-modal="true"]', 'div[aria-label*="Login"]',
                'div[aria-label*="เข้าสู่ระบบ"]', 'div[class*="contextualLayer"]'
            ];
            annoyingSelectors.forEach(sel => {
                document.querySelectorAll(sel).forEach(el => {
                    if (el.textContent?.includes("Login") || el.textContent?.includes("เข้าสู่ระบบ") || el.textContent?.includes("Sign Up")) el.remove();
                });
            });
        });

        const postHandle = await page.evaluateHandle(() => {
            let articles = Array.from(document.querySelectorAll('[role="article"]'));
            const storyMessages = document.querySelectorAll('[data-ad-rendering-role="story_message"]');

            storyMessages.forEach(msg => {
                let curr = msg.parentElement;
                let found = false;
                for (let k = 0; k < 10; k++) {
                    if (curr && curr.hasAttribute('aria-posinset')) {
                        articles.push(curr);
                        found = true;
                        break;
                    }
                    curr = curr?.parentElement || null;
                }
                if (!found) {
                    let fallback = msg.parentElement;
                    for (let k = 0; k < 6; k++) if (fallback) fallback = fallback.parentElement;
                    if (fallback) articles.push(fallback);
                }
            });
            articles = [...new Set(articles)];

            for (const el of articles) {
                const htmlEl = el as HTMLElement;
                if (htmlEl.dataset.captured === "true") continue;

                const rect = htmlEl.getBoundingClientRect();
                const partiallyVisible = rect.bottom > 80 && rect.top < window.innerHeight - 80 && rect.height > 250;
                if (!partiallyVisible) continue;

                const key = htmlEl.getAttribute("aria-posinset") ||
                    htmlEl.querySelector('a[href*="/posts/"]')?.getAttribute("href") ||
                    htmlEl.innerText.slice(0, 120);
                if (!key) continue;

                htmlEl.dataset.captureKey = btoa(encodeURIComponent(key));
                return htmlEl;
            }
            return null;
        });

        const postElement = postHandle.asElement();
        if (!postElement) {
            await page.mouse.wheel(0, 400);
            await page.waitForTimeout(2000);
            safetyScroll++;
            continue;
        }

        const postKey = await postElement.evaluate(el => el.dataset.captureKey!);
        if (capturedKeys.has(postKey)) {
            await postElement.evaluate(el => el.dataset.captured = "true");
            continue;
        }

        const freshPost = await page.$(`[data-capture-key="${postKey}"]`);
        if (!freshPost) { safetyScroll++; continue; }

        await freshPost.scrollIntoViewIfNeeded();
        await page.waitForTimeout(1500);

        // Expand "See more"
        await freshPost.evaluate(el => {
            const btn = Array.from(el.querySelectorAll('div[role="button"]'))
                .find(b => b.textContent?.includes("See more") || b.textContent?.includes("ดูเพิ่มเติม"));
            if (btn) (btn as HTMLElement).click();
        });
        await page.waitForTimeout(1500);

        // Get Permalink before hiding details
        const permalink = await freshPost.evaluate(el => {
            const linkEl = el.querySelector('a[href*="/posts/"], a[href*="permalink.php"]');
            return linkEl ? (linkEl as HTMLAnchorElement).href : "";
        });

        // Hide comments for cleaner post screenshot
        await freshPost.evaluate(el => {
            const hideSelectors = ['[aria-label*="Comment"]', '[aria-label*="แสดงความคิดเห็น"]', '[aria-label*="Reply"]', 'ul', '.x1n2onr6.x1g0dm76'];
            hideSelectors.forEach(s => el.querySelectorAll(s).forEach(n => (n as HTMLElement).style.display = "none"));
        });

        // Wait for images
        await freshPost.evaluate(async el => {
            const imgs = Array.from(el.querySelectorAll("img"));
            await Promise.all(imgs.filter(img => !img.complete).map(img => new Promise(res => { img.onload = img.onerror = res; })));
        });

        const fileName = `post-${capturedPosts.length + 1}-${Date.now()}.png`;
        const filePath = path.join(process.cwd(), "public", fileName);
        await freshPost.screenshot({ path: filePath });

        capturedPosts.push({ key: postKey, screenshotPath: `/${fileName}`, permalink });
        capturedKeys.add(postKey);
        await freshPost.evaluate(el => el.dataset.captured = "true");
        await page.mouse.wheel(0, 500);
        await page.waitForTimeout(1600);
    }

    return capturedPosts;
}

/**
 * Captures comments from a specific Facebook Post URL.
 * Extracted from capture_comment/route.ts
 */
export async function captureFacebookComments(
    page: Page,
    limit: number = 5
): Promise<string[]> {
    const capturedFiles: string[] = [];
    const capturedKeys = new Set<string>();
    let safetyScroll = 0;
    const MAX_SAFETY_SCROLL = limit * 20;

    // Initial navigation is handled by caller (page.goto)
    // Preliminary logic to trigger comments
    await page.mouse.wheel(0, 1000);
    await page.waitForTimeout(4000);

    // Expand "View more comments"
    await page.evaluate(() => {
        const expandPatterns = ["View more comments", "ดูความคิดเห็นเพิ่มเติม", "View all", "ดูคอมเมนต์ทั้งหมด", "ดูความคิดเห็น", "View comments", "แสดงความคิดเห็น"];
        const elements = Array.from(document.querySelectorAll('span, div[role="button"]'));
        for (const el of elements) {
            if (expandPatterns.some(p => el.textContent?.includes(p))) (el as HTMLElement).click();
        }
    });
    await page.waitForTimeout(6000);

    // Try switching comment order to newest/latest.
    await page.evaluate(() => {
        const sortTriggerPatterns = [
            "Most relevant", "Top comments", "All comments",
            "ที่เกี่ยวข้องมากที่สุด", "ความคิดเห็นเด่น", "ความคิดเห็นทั้งหมด"
        ];
        const newestPatterns = [
            "Newest", "Latest", "Newest first",
            "ล่าสุด", "ใหม่ล่าสุด", "ล่าสุดก่อน"
        ];

        const clickable = Array.from(
            document.querySelectorAll('div[role="button"], span, a[role="link"]')
        ) as HTMLElement[];
        const sortBtn = clickable.find(el =>
            sortTriggerPatterns.some(p => el.textContent?.includes(p))
        );
        if (sortBtn) sortBtn.click();

        const newestBtn = clickable.find(el =>
            newestPatterns.some(p => el.textContent?.includes(p))
        );
        if (newestBtn) newestBtn.click();
    }).catch(() => { });
    await page.waitForTimeout(1500);

    // Broad Hide Distractions + Compose Boxes
    await page.evaluate(() => {
        const toHide = ['[role="banner"]', '[role="navigation"]', '#pagelet_bluebar'];
        toHide.forEach(s => document.querySelectorAll(s).forEach(el => (el as HTMLElement).style.display = 'none'));

        // Hard Hide Compose Boxes & Identity (Axis Ai)
        const composeSelectors = [
            '[role="textbox"]', '[contenteditable="true"]',
            'div[aria-label*="Comment as"]', 'div[aria-label*="แสดงความคิดเห็นในชื่อ"]',
            'div[aria-label*="Write a comment"]', 'div[aria-placeholder*="Comment"]',
            'div[aria-label*="Axis Ai"]'
        ];
        composeSelectors.forEach(sel => {
            document.querySelectorAll(sel).forEach(el => {
                let curr: HTMLElement | null = el as HTMLElement;
                for (let i = 0; i < 6; i++) {
                    if (!curr) break;
                    if (curr.getAttribute('role') === 'article' || curr.tagName === 'FORM') {
                        curr.style.setProperty('display', 'none', 'important');
                        break;
                    }
                    curr = curr.parentElement;
                }
                (el as HTMLElement).style.setProperty('display', 'none', 'important');
            });
        });
    }).catch(() => { });

    let consecutiveEmptyCycles = 0;

    while (capturedFiles.length < limit && safetyScroll < MAX_SAFETY_SCROLL) {
        console.log(`[CORE] Comment Cycle: ${capturedFiles.length}/${limit} (Empty: ${consecutiveEmptyCycles})`);

        // Kill more popups
        await page.evaluate(() => {
            document.querySelectorAll('div[role="dialog"], div[aria-modal="true"]').forEach(el => {
                const text = el.textContent || "";
                if (text.includes("Login") || text.includes("Sign Up") || text.includes("เข้าสู่ระบบ")) el.remove();
            });
        });

        const commentHandle = await page.evaluateHandle(() => {
            const articles = Array.from(document.querySelectorAll('[role="article"]'));
            for (let i = 0; i < articles.length; i++) {
                const article = articles[i] as HTMLElement;
                if (article.dataset.captured === "true") continue;

                const ariaLabel = article.getAttribute('aria-label') || '';
                const isComment = ariaLabel.includes('ความคิดเห็น') || ariaLabel.includes('Comment') || ariaLabel.includes('Reply') || ariaLabel.includes('ตอบกลับ');
                if (!isComment) continue;

                // Positive Identification: Must have a Comment ID/Permalink
                const hasId = article.querySelector('a[href*="comment_id="]') !== null ||
                    article.querySelector('a[href*="/posts/"][href*="?__cft__"]') !== null ||
                    article.querySelector('a[href*="permalink.php?story_fbid="]') !== null;

                const combinedText = (article.innerText + " " + ariaLabel).toLowerCase();
                const isComposeBox = !hasId || combinedText.includes("comment as") || combinedText.includes("axis ai") || article.querySelector('[role="textbox"]') !== null;

                if (isComposeBox) {
                    article.dataset.captured = "true";
                    article.style.display = 'none';
                    continue;
                }

                const rect = article.getBoundingClientRect();
                if (rect.height < 20 || rect.top > window.innerHeight) continue;

                article.dataset.captureKey = btoa(encodeURI(ariaLabel.substring(0, 100) + "_c" + i));
                return article;
            }
            return null;
        });

        const commentElement = commentHandle.asElement();
        if (!commentElement) {
            await page.mouse.wheel(0, 500);
            await page.waitForTimeout(2000);
            safetyScroll++;
            consecutiveEmptyCycles++;

            // EARLY EXIT: If scrolled 6 times and still no comment found, assume no more exist.
            if (consecutiveEmptyCycles >= 6) {
                console.log(`[CORE] No comments found after ${consecutiveEmptyCycles} scrolls. Stopping.`);
                break;
            }
            continue;
        }

        const commentKey = await commentElement.evaluate(el => el.dataset.captureKey!);
        if (capturedKeys.has(commentKey)) {
            await commentElement.evaluate(el => el.dataset.captured = "true");
            continue;
        }

        await commentElement.scrollIntoViewIfNeeded();
        await page.waitForTimeout(1000);

        const freshEl = await page.$(`[data-capture-key="${commentKey}"]`);
        if (freshEl) {
            await freshEl.evaluate(el => {
                const seeMore = Array.from(el.querySelectorAll('div[role="button"]'))
                    .find(b => b.textContent?.includes("See more") || b.textContent?.includes("ดูเพิ่มเติม"));
                if (seeMore) (seeMore as HTMLElement).click();
            });
            await page.waitForTimeout(1000);

            const fileName = `comment-${capturedFiles.length + 1}-${Date.now()}.png`;
            const filePath = path.join(process.cwd(), "public", fileName);
            await freshEl.screenshot({ path: filePath });
            capturedFiles.push(`/${fileName}`);
            capturedKeys.add(commentKey);
            await freshEl.evaluate(el => el.dataset.captured = "true");

            // Reset consecutive failures on success
            consecutiveEmptyCycles = 0;
        } else {
            consecutiveEmptyCycles++;
        }

        await page.mouse.wheel(0, 300);
        await page.waitForTimeout(700);
    }

    return capturedFiles;
}
