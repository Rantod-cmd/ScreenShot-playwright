import { Page } from "playwright";
import path from "path";
import fs from "fs";

export interface ExtractedComment {
    author: string;
    text: string;
    timestamp: string;
}

export interface ExtractedPost {
    index: number;
    caption: string;
    author: string;
    timestamp: string;
    images: string[];       // URLs ของรูปภาพที่ download แล้ว (local path)
    permalink: string;
    comments: ExtractedComment[];
}

/**
 * ดึงข้อมูลโพสต์ทั้งหมดจาก Facebook Page/Feed URL
 * รวม caption, รูปภาพ, และคอมเมนต์ จัดกลุ่มเป็นชุดต่อโพสต์
 */
export async function extractFacebookPosts(
    page: Page,
    limit: number = 3
): Promise<ExtractedPost[]> {
    const extractedPosts: ExtractedPost[] = [];
    const capturedKeys = new Set<string>();
    const capturedContentFingerprints = new Set<string>();
    let safetyScroll = 0;
    const MAX_SAFETY_SCROLL = limit * 10;

    const normalizeText = (value: string): string =>
        (value || "").replace(/\s+/g, " ").trim().toLowerCase();
    const normalizePermalink = (value: string): string => {
        if (!value) return "";
        try {
            const u = new URL(value);
            u.hash = "";
            const kept = ["story_fbid", "fbid", "id", "comment_id"];
            const nextParams = new URLSearchParams();
            for (const key of kept) {
                const v = u.searchParams.get(key);
                if (v) nextParams.set(key, v);
            }
            u.search = nextParams.toString();
            return u.toString().replace(/\/+$/, "");
        } catch {
            return value.split("#")[0].trim();
        }
    };
    const buildPostFingerprint = (post: {
        caption: string;
        author: string;
        timestamp: string;
        permalink: string;
    }): string => {
        const permalink = normalizePermalink(post.permalink);
        if (permalink) return `permalink:${permalink}`;
        return [
            "content",
            normalizeText(post.author),
            normalizeText(post.timestamp),
            normalizeText(post.caption).slice(0, 220),
        ].join("|");
    };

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

    while (extractedPosts.length < limit && safetyScroll < MAX_SAFETY_SCROLL) {
        console.log(`[EXTRACT] Post Cycle: ${extractedPosts.length}/${limit} (Scroll: ${safetyScroll})`);

        // Kill popups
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
            let articles = Array.from(
                document.querySelectorAll(
                    '[role="article"], div[data-pagelet^="FeedUnit"], div[data-pagelet*="FeedUnit_"]'
                )
            );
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
                if (htmlEl.dataset.extracted === "true") continue;

                const ariaLabel = (htmlEl.getAttribute("aria-label") || "").toLowerCase();
                const looksLikeComment =
                    ariaLabel.includes("comment") ||
                    ariaLabel.includes("reply") ||
                    ariaLabel.includes("ความคิดเห็น") ||
                    ariaLabel.includes("ตอบกลับ");
                if (looksLikeComment) continue;

                const rect = htmlEl.getBoundingClientRect();
                const partiallyVisible =
                    rect.bottom > 40 &&
                    rect.top < window.innerHeight - 40 &&
                    rect.height > 120;
                if (!partiallyVisible) continue;

                const key = htmlEl.getAttribute("aria-posinset") ||
                    htmlEl.getAttribute("data-pagelet") ||
                    htmlEl.querySelector('a[href*="/posts/"], a[href*="permalink.php"], a[href*="/reel/"]')?.getAttribute("href") ||
                    htmlEl.innerText.slice(0, 120);
                if (!key) continue;

                htmlEl.dataset.extractKey = btoa(encodeURIComponent(key));
                return htmlEl;
            }
            return null;
        });

        const postElement = postHandle.asElement();
        if (!postElement) {
            await page.mouse.wheel(0, 800);
            await page.waitForTimeout(2000);
            safetyScroll++;
            continue;
        }

        const postKey = await postElement.evaluate(el => el.dataset.extractKey!);
        if (capturedKeys.has(postKey)) {
            await postElement.evaluate(el => el.dataset.extracted = "true");
            continue;
        }

        const freshPost = await page.$(`[data-extract-key="${postKey}"]`);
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

        // Extract data from post
        const postData = await freshPost.evaluate(el => {
            // Caption
            const storyMsg = el.querySelector('[data-ad-rendering-role="story_message"]') ||
                el.querySelector('[data-ad-comet-preview="message"]') ||
                el.querySelector('div[dir="auto"]');
            const caption = storyMsg ? (storyMsg as HTMLElement).innerText.trim() : "";

            // Author
            const authorLink = el.querySelector('a[role="link"][aria-label]') ||
                el.querySelector('h2 a, h3 a, h4 a, strong a');
            const author = authorLink ? (authorLink as HTMLElement).innerText.trim() : "";

            // Timestamp
            const timeEl = el.querySelector('abbr') ||
                el.querySelector('a[href*="/posts/"] span') ||
                el.querySelector('span[id] a[role="link"]');
            const timestamp = timeEl ? (timeEl as HTMLElement).innerText.trim() : "";

            // Permalink
            const linkEl = el.querySelector(
                'a[href*="/posts/"], a[href*="permalink.php"], a[href*="story_fbid="], a[href*="/reel/"]'
            );
            const permalink = linkEl ? (linkEl as HTMLAnchorElement).href : "";

            // Image URLs (full-size from post content area)
            const imgEls = Array.from(el.querySelectorAll('img'));
            const imageUrls: string[] = [];
            for (const img of imgEls) {
                const src = img.src || "";
                // Filter: only actual post images (skip profile pics, emoji, icons)
                const w = img.naturalWidth || img.width || 0;
                if (src && w > 100 && !src.includes("emoji") && !src.includes("rsrc.php")) {
                    imageUrls.push(src);
                }
            }

            return { caption, author, timestamp, permalink, imageUrls };
        });

        const hasUsablePayload =
            postData.caption.trim().length > 0 ||
            postData.author.trim().length > 0 ||
            postData.permalink.trim().length > 0 ||
            postData.imageUrls.length > 0;
        if (!hasUsablePayload) {
            await freshPost.evaluate(el => el.dataset.extracted = "true");
            safetyScroll++;
            continue;
        }

        const fingerprint = buildPostFingerprint(postData);
        if (capturedContentFingerprints.has(fingerprint)) {
            await freshPost.evaluate(el => el.dataset.extracted = "true");
            await page.mouse.wheel(0, 450);
            await page.waitForTimeout(800);
            safetyScroll++;
            continue;
        }

        // Download images locally
        const localImages: string[] = [];
        const postIndex = extractedPosts.length + 1;
        const imgDir = path.join(process.cwd(), "public", "extracted");
        if (!fs.existsSync(imgDir)) fs.mkdirSync(imgDir, { recursive: true });

        for (let i = 0; i < postData.imageUrls.length; i++) {
            try {
                const imgUrl = postData.imageUrls[i];
                const response = await page.request.get(imgUrl);
                if (response.ok()) {
                    const buffer = await response.body();
                    const imgFileName = `post-${postIndex}-img-${i + 1}-${Date.now()}.jpg`;
                    const imgPath = path.join(imgDir, imgFileName);
                    fs.writeFileSync(imgPath, buffer);
                    localImages.push(`/extracted/${imgFileName}`);
                }
            } catch (e) {
                console.error(`[EXTRACT] Failed to download image ${i + 1} for post ${postIndex}:`, e);
            }
        }

        extractedPosts.push({
            index: postIndex,
            caption: postData.caption,
            author: postData.author,
            timestamp: postData.timestamp,
            images: localImages,
            permalink: postData.permalink,
            comments: [], // จะเติมทีหลังจาก extractComments
        });

        capturedKeys.add(postKey);
        capturedContentFingerprints.add(fingerprint);
        await freshPost.evaluate(el => el.dataset.extracted = "true");
        await page.mouse.wheel(0, 500);
        await page.waitForTimeout(1600);
    }

    return extractedPosts;
}

/**
 * ดึงคอมเมนต์ทั้งหมดจากหน้าโพสต์ Facebook (เป็นข้อความ)
 */
export async function extractFacebookComments(
    page: Page,
    limit: number = 50
): Promise<ExtractedComment[]> {
    const comments: ExtractedComment[] = [];
    const capturedKeys = new Set<string>();
    let safetyScroll = 0;
    const MAX_SAFETY_SCROLL = limit * 5;

    // Scroll down to trigger comment loading
    await page.mouse.wheel(0, 1000);
    await page.waitForTimeout(4000);

    // Expand "View more comments"
    await page.evaluate(() => {
        const expandPatterns = [
            "View more comments", "ดูความคิดเห็นเพิ่มเติม", "View all",
            "ดูคอมเมนต์ทั้งหมด", "ดูความคิดเห็น", "View comments", "แสดงความคิดเห็น",
            "Most relevant", "ที่เกี่ยวข้องมากที่สุด"
        ];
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

    // Hide distractions
    await page.evaluate(() => {
        const toHide = ['[role="banner"]', '[role="navigation"]', '#pagelet_bluebar'];
        toHide.forEach(s => document.querySelectorAll(s).forEach(el => (el as HTMLElement).style.display = 'none'));
    }).catch(() => { });

    let consecutiveEmptyCycles = 0;

    while (comments.length < limit && safetyScroll < MAX_SAFETY_SCROLL) {
        // Kill popups
        await page.evaluate(() => {
            document.querySelectorAll('div[role="dialog"], div[aria-modal="true"]').forEach(el => {
                const text = el.textContent || "";
                if (text.includes("Login") || text.includes("Sign Up") || text.includes("เข้าสู่ระบบ")) el.remove();
            });
        });

        const commentData = await page.evaluate((capturedKeysArr: string[]) => {
            const capturedSet = new Set(capturedKeysArr);
            const articles = Array.from(document.querySelectorAll('[role="article"]'));

            for (let i = 0; i < articles.length; i++) {
                const article = articles[i] as HTMLElement;
                if (article.dataset.extracted === "true") continue;

                const ariaLabel = article.getAttribute('aria-label') || '';
                const isComment = ariaLabel.includes('ความคิดเห็น') || ariaLabel.includes('Comment') ||
                    ariaLabel.includes('Reply') || ariaLabel.includes('ตอบกลับ');
                if (!isComment) continue;

                // Must have a Comment ID
                const hasId = article.querySelector('a[href*="comment_id="]') !== null ||
                    article.querySelector('a[href*="/posts/"][href*="?__cft__"]') !== null ||
                    article.querySelector('a[href*="permalink.php?story_fbid="]') !== null;

                const combinedText = (article.innerText + " " + ariaLabel).toLowerCase();
                const isComposeBox = !hasId || combinedText.includes("comment as") ||
                    combinedText.includes("axis ai") || article.querySelector('[role="textbox"]') !== null;

                if (isComposeBox) {
                    article.dataset.extracted = "true";
                    article.style.display = 'none';
                    continue;
                }

                const key = btoa(encodeURI(ariaLabel.substring(0, 100) + "_c" + i));
                if (capturedSet.has(key)) {
                    article.dataset.extracted = "true";
                    continue;
                }

                // Expand "See more"
                const seeMore = Array.from(article.querySelectorAll('div[role="button"]'))
                    .find(b => b.textContent?.includes("See more") || b.textContent?.includes("ดูเพิ่มเติม"));
                if (seeMore) (seeMore as HTMLElement).click();

                // Extract comment data
                const authorEl = article.querySelector('a[role="link"] span') ||
                    article.querySelector('a[role="link"]');
                const author = authorEl ? (authorEl as HTMLElement).innerText.trim() : "";

                // Comment text: get the main text content (skip author name area)
                const textBlocks = Array.from(article.querySelectorAll('div[dir="auto"], span[dir="auto"]'));
                let text = "";
                for (const block of textBlocks) {
                    const blockText = (block as HTMLElement).innerText.trim();
                    if (blockText && blockText !== author && blockText.length > 1) {
                        text = blockText;
                        break;
                    }
                }

                // Timestamp
                const timeEl = article.querySelector('a[role="link"] abbr') ||
                    article.querySelector('ul a[role="link"]');
                const timestamp = timeEl ? (timeEl as HTMLElement).innerText.trim() : "";

                article.dataset.extracted = "true";
                return { author, text, timestamp, key };
            }
            return null;
        }, Array.from(capturedKeys));

        if (!commentData) {
            await page.mouse.wheel(0, 500);
            await page.waitForTimeout(2000);
            safetyScroll++;
            consecutiveEmptyCycles++;
            if (consecutiveEmptyCycles >= 8) {
                console.log(`[EXTRACT] No more comments after ${consecutiveEmptyCycles} empty scrolls.`);
                break;
            }
            continue;
        }

        capturedKeys.add(commentData.key);
        comments.push({
            author: commentData.author,
            text: commentData.text,
            timestamp: commentData.timestamp,
        });
        consecutiveEmptyCycles = 0;

        console.log(`[EXTRACT] Comment ${comments.length}: ${commentData.author} - ${commentData.text.substring(0, 50)}...`);
    }

    return comments;
}
