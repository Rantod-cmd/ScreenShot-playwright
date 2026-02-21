# Facebook Automation Tool - AI Agent Instructions

## Project Overview
This is a Next.js application that automates Facebook post capture and extraction using Playwright browser automation. It provides APIs for taking screenshots of posts and extracting text content, images, and comments from Facebook pages.

## Architecture
- **Framework**: Next.js 16 with TypeScript
- **Browser Automation**: Playwright with Chromium
- **APIs**: 
  - `/api/capture` - Takes screenshots of Facebook posts
  - `/api/extract_posts` - Extracts text, images, and comments
  - `/api/capture_comment` - Captures comment screenshots
  - `/api/capture_post_comment` - Captures post+comment screenshots
- **Cookie Management**: Auto-converts Facebook browser cookies to Playwright storage state
- **Deployment**: Docker with mounted volumes for cookies and public files

## Key Files & Components

### Core Logic
- `lib/facebook-extract.ts` - Text extraction from Facebook posts and comments
- `lib/facebook-logic.ts` - Screenshot capture logic for posts
- `lib/cookies-to-state.ts` - Converts facebook.json cookies to Playwright state.json

### APIs
- `app/api/extract_posts/route.ts` - Main extraction endpoint with fallback logic
- `app/api/capture/route.ts` - Screenshot capture endpoint
- `app/api/capture_comment/route.ts` - Comment screenshot capture

### UI
- `app/page.tsx` - Main capture interface
- `app/extract/page.tsx` - Post extraction interface
- `app/comments/page.tsx` - Comment capture interface
- `app/post-comment/page.tsx` - Combined post+comment interface

## Critical Workflows

### Cookie Setup
1. Export cookies from Facebook using browser extension (Cookie Editor)
2. Save as `cookies/facebook.json`
3. System auto-converts to `cookies/state.json` on each API call
4. Mount `cookies/` folder in Docker for persistence

### Testing & Debugging
- Use `scripts/test-capture.ts --url=https://www.facebook.com/page --limit=3` to test capture API
- Use `scripts/test-minimal.js` for basic connectivity tests
- Debug files saved to `public/debug/` and `public/` (failure diagnostics)
- Check browser console logs prefixed with `[EXTRACT API]` or `[BROWSER:label]`

### Browser Automation Patterns
- **Anti-detection**: `--disable-blink-features=AutomationControlled`, undefined webdriver
- **Thai locale**: `th-TH` locale, Thai user agent headers
- **URL variants**: Try `www.facebook.com`, `web.facebook.com`, `m.facebook.com`
- **Fallback strategy**: Authenticated cookies → public access
- **DOM selectors**: `[role="article"]`, `[data-pagelet^="FeedUnit"]`, `[data-ad-rendering-role="story_message"]`

### Error Handling
- Detect login pages by title/content: "login", "เข้าสู่ระบบ", "checkpoint"
- Detect error pages: "error", "มีบางอย่างผิดพลาด", "temporarily blocked"
- Save failure diagnostics as HTML files in `public/`
- Return structured debug info: pageTitle, currentUrl, screenshot, domStats, attemptLogs

## Development Commands

### Local Development
```bash
npm run dev          # Start Next.js dev server
npm run build        # Build for production
npm run start        # Start production server
npm run lint         # Run ESLint
```

### Docker Deployment
```bash
docker-compose up -d  # Start with mounted volumes
# Edit cookies/facebook.json on host, restart container
```

### Testing Scripts
```bash
# Test capture API
npx tsx scripts/test-capture.ts --url=https://www.facebook.com/example --limit=5

# Test extraction API
npx tsx scripts/validate-route.ts

# Debug DOM inspection
npx tsx scripts/inspect-dom.ts --url=https://www.facebook.com/example
```

## Code Patterns & Conventions

### Facebook DOM Handling
- Hide distractions: banners, navigation, stories with `display: none`
- Remove popups: login dialogs, contextual layers
- Scroll incrementally: `page.mouse.wheel(0, 800)` with timeouts
- Expand content: Click "See more" / "ดูเพิ่มเติม" buttons
- Mark processed elements: `dataset.extracted = "true"`

### Data Structures
```typescript
interface ExtractedPost {
  index: number;
  caption: string;
  author: string;
  timestamp: string;
  images: string[];     // Local file paths after download
  permalink: string;
  comments: ExtractedComment[];
}

interface ExtractedComment {
  author: string;
  text: string;
  timestamp: string;
}
```

### Browser Context Setup
```typescript
const context = await browser.newContext({
  viewport: { width: 1440, height: 1080 },
  deviceScaleFactor: 2.0,
  storageState: statePath,
  locale: "th-TH",
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36...",
  extraHTTPHeaders: { "Accept-Language": "th-TH,th;q=0.9,en-US;q=0.8,en;q=0.7" }
});
```

### Error Response Format
```typescript
{
  error: "Descriptive message in Thai/English",
  debug: {
    pageTitle: string,
    currentUrl: string,
    screenshot: "/debug/filename.png",
    domStats: { articleCount: number, feedUnitCount: number, storyMessageCount: number },
    attempts: string[],
    htmlSnippet: "/failure-diagnostics-timestamp.html"
  }
}
```

## Common Issues & Solutions

### No Posts Extracted
- Check if Facebook page requires login (try public fallback)
- Verify cookies are fresh (re-export facebook.json)
- Try different URL variants (www vs web vs m)
- Check DOM stats in debug response

### Browser Launch Failures
- Ensure Docker has proper permissions for Chromium
- Check `--no-sandbox` flags are set
- Verify all Playwright system dependencies installed

### Cookie Issues
- Export cookies while logged into Facebook
- Ensure facebook.json has correct domain (.facebook.com)
- Check state.json is generated correctly after syncStateFromFacebookCookies()

### Performance
- Increase timeouts for slow connections (120s navigation, 15s networkidle)
- Reduce limit for faster testing
- Use headless: true for production

## File Organization
- `lib/` - Core business logic and utilities
- `app/api/` - API route handlers
- `app/` - Next.js pages and components
- `scripts/` - Development and debugging utilities
- `public/` - Static files, debug outputs, diagnostics
- `cookies/` - Facebook authentication data (gitignored)</content>
<parameter name="filePath">/home/naeiger/ScreenShot-playwright/.github/copilot-instructions.md