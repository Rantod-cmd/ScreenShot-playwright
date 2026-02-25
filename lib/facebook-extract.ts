import { Page } from "playwright";
import path from "path";
import fs from "fs";

export interface ExtractedComment {
    author: string;
    text: string;
    timestamp: string;
    isReply: boolean;   // true = reply ใต้คอมเมนต์, false = top-level comment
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

            // Permalink — try multiple known FB URL formats
            const linkEl = el.querySelector(
                'a[href*="/posts/"], a[href*="permalink.php"], a[href*="story_fbid="], a[href*="/reel/"], a[href*="/videos/"], a[href*="/photos/"]'
            );
            const permalink = linkEl ? (linkEl as HTMLAnchorElement).href : "";
            console.log('[EXTRACT] permalink found:', permalink.substring(0, 100) || '(none)');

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
                const imgUrl = encodeURI(postData.imageUrls[i]);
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
 * ดึงคอมเมนต์ทีละ 1 อัน โดย scroll เข้าหาคอมเมนต์แต่ละตัว แล้วดึงข้อมูลทันที
 * (Pattern เดียวกับ captureFacebookComments ใน facebook-logic.ts)
 *
 * Comment Detection: ใช้ aria-label (แทนการนับ depth)
 * - aria-label มี "ความคิดเห็น" / "Comment" → คอมเมนต์ ✅
 * - ไม่มี comment_id link → compose box → skip
 */
export async function extractFacebookComments(
    page: Page,
    limit: number = 9999
): Promise<ExtractedComment[]> {
    const comments: ExtractedComment[] = [];
    const capturedKeys = new Set<string>();
    let safetyScroll = 0;
    const MAX_SAFETY_SCROLL = 400;

    console.log(`[COMMENT] Starting one-by-one extraction (limit=${limit})`);

    // ── Phase 1: Load comment section ──
    for (let s = 0; s < 10; s++) {
        await page.mouse.wheel(0, 1500);
        await page.waitForTimeout(800);
    }
    await page.waitForTimeout(4000);

    // Helper: click expand buttons (comments + replies)
    const expandMoreComments = async () => {
        for (let attempt = 0; attempt < 8; attempt++) {
            const clicked = await page.evaluate(() => {
                const patterns = [
                    // comments
                    "View more comments", "ดูความคิดเห็นเพิ่มเติม",
                    "View all comments", "ดูคอมเมนต์ทั้งหมด",
                    "View previous comments", "ดูความคิดเห็นก่อนหน้า",
                    "View comments", "ดูความคิดเห็น",
                    "See more comments",
                    // replies
                    "View", "ดูการตอบกลับ", "replies", "การตอบกลับ",
                    "Hide replies",
                ];
                const btns = Array.from(document.querySelectorAll(
                    'div[role="button"], span[role="button"], span.x1i10hfl, a[role="button"]'
                ));
                let c = 0;
                for (const el of btns) {
                    const txt = (el as HTMLElement).innerText?.trim() || "";
                    // match "View X replies" / "ดูการตอบกลับ X รายการ" patterns
                    const isReplyBtn = /^(View|ดู).*(repl|ตอบกลับ)/i.test(txt);
                    if (isReplyBtn || patterns.some(p => txt === p)) {
                        (el as HTMLElement).click();
                        c++;
                    }
                }
                return c;
            }).catch(() => 0);
            if (clicked === 0) break;
            console.log(`[COMMENT] expand attempt ${attempt + 1}: clicked ${clicked}`);
            await page.waitForTimeout(3000);
        }
    };

    await expandMoreComments();
    await page.waitForTimeout(3000);

    // Switch to "All comments"
    await page.evaluate(() => {
        const triggers = ["Most relevant", "Top comments", "ที่เกี่ยวข้องมากที่สุด", "ความคิดเห็นเด่น"];
        const all = Array.from(document.querySelectorAll('div[role="button"], span, a[role="link"]')) as HTMLElement[];
        const btn = all.find(el => triggers.some(p => el.textContent?.includes(p)));
        if (btn) btn.click();
    }).catch(() => { });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
        const patterns = ["All comments", "ความคิดเห็นทั้งหมด"];
        const all = Array.from(document.querySelectorAll('div[role="menuitem"], div[role="option"], div[role="button"], span')) as HTMLElement[];
        const btn = all.find(el => patterns.some(p => el.textContent?.includes(p)));
        if (btn) btn.click();
    }).catch(() => { });
    await page.waitForTimeout(3000);

    await expandMoreComments();
    await page.waitForTimeout(2000);

    // Hide distractions
    await page.evaluate(() => {
        ['[role="banner"]', '[role="navigation"]', '#pagelet_bluebar'].forEach(s =>
            document.querySelectorAll(s).forEach(el => (el as HTMLElement).style.display = 'none')
        );
    }).catch(() => { });

    // ── Diagnostic: log DOM article structure ──
    const diag = await page.evaluate(() => {
        const arts = Array.from(document.querySelectorAll('[role="article"]'));
        return arts.slice(0, 40).map((el, i) => {
            let depth = 0, p = el.parentElement;
            while (p) { if (p.getAttribute('role') === 'article') depth++; p = p.parentElement; }
            return { i, depth, label: (el.getAttribute('aria-label') || '').substring(0, 60), hasTextbox: !!el.querySelector('[role="textbox"]') };
        });
    });
    console.log(`[COMMENT] DOM: ${diag.length} articles`);
    diag.forEach(d => console.log(`  #${d.i} depth=${d.depth} tb=${d.hasTextbox} "${d.label}"`));

    // ── Phase 2: One-by-one scroll-and-extract loop ──
    let consecutiveEmpty = 0;

    while (comments.length < limit && safetyScroll < MAX_SAFETY_SCROLL) {
        // Remove popups
        await page.evaluate(() => {
            document.querySelectorAll('div[role="dialog"], div[aria-modal="true"]').forEach(el => {
                if ((el.textContent || "").match(/Login|Sign Up|เข้าสู่ระบบ/)) el.remove();
            });
        });

        // Find the FIRST uncaptured comment element (one at a time — same as captureFacebookComments)
        const commentHandle = await page.evaluateHandle(() => {
            const articles = Array.from(document.querySelectorAll('[role="article"]'));
            for (let i = 0; i < articles.length; i++) {
                const article = articles[i] as HTMLElement;
                if (article.dataset.extracted === "true") continue;

                // Identify as comment via aria-label
                const ariaLabel = article.getAttribute('aria-label') || '';
                const isComment =
                    ariaLabel.includes('ความคิดเห็น') ||
                    ariaLabel.includes('Comment') ||
                    ariaLabel.includes('Reply') ||
                    ariaLabel.includes('ตอบกลับ');
                if (!isComment) continue;

                // Detect compose/write boxes — rely on textbox presence and text keywords
                // (do NOT require comment_id link — different posts use different URL formats)
                const combinedText = (article.innerText + ' ' + ariaLabel).toLowerCase();
                const isComposeBox =
                    article.querySelector('[role="textbox"]') !== null ||
                    article.querySelector('[contenteditable="true"]') !== null ||
                    combinedText.includes('comment as') ||
                    combinedText.includes('write a comment') ||
                    combinedText.includes('แสดงความคิดเห็นในชื่อ') ||
                    combinedText.includes('write a public');

                if (isComposeBox) {
                    article.dataset.extracted = "true";
                    continue;
                }

                // Assign key for dedup (no viewport check needed — scrollIntoViewIfNeeded handles that)
                article.dataset.extractKey = btoa(encodeURI(ariaLabel.substring(0, 100) + '_c' + i));
                return article;
            }
            return null;
        });

        const commentElement = commentHandle.asElement();

        if (!commentElement) {
            // No comment visible → scroll small step and retry
            await page.mouse.wheel(0, 300);
            await page.waitForTimeout(1500);
            safetyScroll++;
            consecutiveEmpty++;

            // Every 3 empty cycles → try to expand more comments
            if (consecutiveEmpty % 3 === 0) {
                await expandMoreComments();
                await page.waitForTimeout(2500);
            }

            // Stop after 8 consecutive empty scrolls
            if (consecutiveEmpty >= 8) {
                console.log(`[COMMENT] No more comments after ${consecutiveEmpty} empty scrolls. Done.`);
                break;
            }
            continue;
        }

        const commentKey = await commentElement.evaluate(el => (el as HTMLElement).dataset.extractKey!);
        if (capturedKeys.has(commentKey)) {
            await commentElement.evaluate(el => (el as HTMLElement).dataset.extracted = "true");
            continue;
        }

        // Scroll this specific comment into view
        // Use short timeout — if element is hidden/invisible (e.g. collapsed reply), skip it
        const scrollOk = await commentElement.scrollIntoViewIfNeeded({ timeout: 5000 })
            .then(() => true)
            .catch(() => false);
        if (!scrollOk) {
            // Element is not visible — mark done and move on
            await commentElement.evaluate(el => (el as HTMLElement).dataset.extracted = "true").catch(() => { });
            continue;
        }
        await page.waitForTimeout(1000);

        // Re-fetch fresh reference after scroll
        const freshEl = await page.$(`[data-extract-key="${commentKey}"]`);
        if (!freshEl) {
            consecutiveEmpty++;
            safetyScroll++;
            continue;
        }

        // Expand "See more" inside comment
        await freshEl.evaluate(el => {
            const seeMore = Array.from(el.querySelectorAll('div[role="button"], span[role="button"]'))
                .find(b => {
                    const t = (b as HTMLElement).innerText || "";
                    return t === "See more" || t === "ดูเพิ่มเติม";
                });
            if (seeMore) (seeMore as HTMLElement).click();
        });
        await page.waitForTimeout(800);

        // Extract author, text, timestamp immediately
        const data = await freshEl.evaluate(el => {
            const aEl = el.querySelector('a[role="link"] span') || el.querySelector('a[role="link"]');
            const author = aEl ? (aEl as HTMLElement).innerText.trim() : "";

            let text = "";
            for (const b of Array.from(el.querySelectorAll('div[dir="auto"], span[dir="auto"]'))) {
                const t = (b as HTMLElement).innerText.trim();
                if (t && t !== author && t.length > 1) { text = t; break; }
            }

            const tEl = el.querySelector('a[role="link"] abbr') || el.querySelector('ul a[role="link"]');
            const timestamp = tEl ? (tEl as HTMLElement).innerText.trim() : "";

            // Detect reply via aria-label
            const label = (el.getAttribute('aria-label') || '').toLowerCase();
            const isReply = label.includes('reply') || label.includes('ตอบกลับ');

            return { author, text, timestamp, isReply };
        });

        // Mark as done regardless of whether we extracted text
        await freshEl.evaluate(el => (el as HTMLElement).dataset.extracted = "true");

        if (data.text) {
            // Content-based dedup
            const raw = `${data.author}|${data.text.substring(0, 120)}`;
            let dedupeKey = "";
            try { dedupeKey = btoa(encodeURIComponent(raw)); } catch { dedupeKey = raw.substring(0, 80); }

            if (!capturedKeys.has(dedupeKey)) {
                capturedKeys.add(commentKey);
                capturedKeys.add(dedupeKey);
                comments.push({ author: data.author, text: data.text, timestamp: data.timestamp, isReply: data.isReply });
                const kind = data.isReply ? 'reply' : 'comment';
                console.log(`[COMMENT] +1 ${kind} (total: ${comments.length}) author="${data.author}"`);
                consecutiveEmpty = 0; // reset counter on success
            } else {
                capturedKeys.add(commentKey);
            }
        } else {
            capturedKeys.add(commentKey);
        }

        // Small scroll step between each comment (300px vs old 1500px)
        await page.mouse.wheel(0, 300);
        await page.waitForTimeout(700);
    }

    console.log(`[COMMENT] ✅ Total: ${comments.length} comments`);
    return comments;
}
