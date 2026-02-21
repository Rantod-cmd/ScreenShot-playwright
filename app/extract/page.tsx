"use client";

import { useState } from "react";

interface ExtractedComment {
    author: string;
    text: string;
    timestamp: string;
}

interface ExtractedPost {
    index: number;
    caption: string;
    author: string;
    timestamp: string;
    images: string[];
    permalink: string;
    comments: ExtractedComment[];
}

interface DebugInfo {
    pageTitle: string;
    currentUrl: string;
    screenshot: string;
}

interface ApiResponse {
    success?: boolean;
    posts?: ExtractedPost[];
    totalPosts?: number;
    totalComments?: number;
    error?: string;
    debug?: DebugInfo;
}

export default function ExtractPage() {
    const [pageUrl, setPageUrl] = useState("");
    const [limit, setLimit] = useState(3);
    const [loading, setLoading] = useState(false);
    const [status, setStatus] = useState("");
    const [result, setResult] = useState<ApiResponse | null>(null);
    const [expandedPosts, setExpandedPosts] = useState<Set<number>>(new Set());
    const [logs, setLogs] = useState<string[]>([]);
    const [showDebug, setShowDebug] = useState(true);

    const addLog = (msg: string) => {
        const time = new Date().toLocaleTimeString("th-TH");
        setLogs(prev => [...prev, `[${time}] ${msg}`]);
    };

    const extract = async () => {
        setLoading(true);
        setResult(null);
        setLogs([]);
        setStatus("กำลังเปิด Facebook และดึงข้อมูล... (อาจใช้เวลา 1-3 นาที)");
        addLog(`เริ่ม Extract: ${pageUrl} (limit: ${limit})`);

        try {
            addLog("กำลังส่ง request ไป API...");
            const res = await fetch("/api/extract_posts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ pageUrl, limit }),
            });

            addLog(`API ตอบกลับ: HTTP ${res.status}`);
            const data: ApiResponse = await res.json();
            setResult(data);
            setStatus("");

            if (data.debug) {
                addLog(`Page Title: ${data.debug.pageTitle}`);
                addLog(`Current URL: ${data.debug.currentUrl}`);
                addLog(`Debug Screenshot: ${data.debug.screenshot}`);
            }
            if (data.success) {
                addLog(`สำเร็จ: ${data.totalPosts} โพสต์, ${data.totalComments} คอมเมนต์`);
            }
            if (data.error) {
                addLog(`❌ Error: ${data.error}`);
            }

            // Auto-expand all posts
            if (data.posts) {
                setExpandedPosts(new Set(data.posts.map(p => p.index)));
            }
        } catch (err) {
            addLog(`❌ Connection failed: ${err}`);
            setResult({ error: "Failed to connect to API" });
            setStatus("");
        } finally {
            setLoading(false);
            addLog("เสร็จสิ้น");
        }
    };

    const togglePost = (index: number) => {
        setExpandedPosts(prev => {
            const next = new Set(prev);
            if (next.has(index)) next.delete(index);
            else next.add(index);
            return next;
        });
    };

    return (
        <main style={{ padding: "40px", maxWidth: "1000px", margin: "0 auto" }}>
            <h1 style={{ fontSize: "28px", marginBottom: "8px" }}>
                📦 Extract Posts &amp; Comments
            </h1>
            <p style={{ color: "#666", marginBottom: "24px" }}>
                ดึงแคปชั่น, รูปภาพ, และคอมเมนต์ทั้งหมด จัดกลุ่มเป็นชุดต่อโพสต์
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginBottom: "20px" }}>
                <input
                    style={{
                        width: "100%",
                        padding: "12px 16px",
                        fontSize: "15px",
                        border: "1px solid #ddd",
                        borderRadius: "8px",
                        outline: "none",
                    }}
                    placeholder="Facebook Page URL (เช่น https://www.facebook.com/PageName)"
                    value={pageUrl}
                    onChange={(e) => setPageUrl(e.target.value)}
                />

                <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        จำนวนโพสต์:
                        <input
                            type="number"
                            min={1}
                            max={20}
                            value={limit}
                            style={{
                                width: "60px",
                                padding: "8px",
                                border: "1px solid #ddd",
                                borderRadius: "6px",
                            }}
                            onChange={(e) => setLimit(Number(e.target.value))}
                        />
                    </label>

                    <button
                        onClick={extract}
                        disabled={loading || !pageUrl}
                        style={{
                            padding: "10px 24px",
                            cursor: loading || !pageUrl ? "not-allowed" : "pointer",
                            backgroundColor: loading ? "#999" : "#2563eb",
                            color: "white",
                            border: "none",
                            borderRadius: "8px",
                            fontSize: "15px",
                            fontWeight: "bold",
                        }}
                    >
                        {loading ? "⏳ กำลังดึงข้อมูล..." : "📦 Extract"}
                    </button>
                </div>
            </div>

            {/* Status */}
            {status && (
                <div style={{
                    padding: "16px",
                    backgroundColor: "#eff6ff",
                    border: "1px solid #bfdbfe",
                    borderRadius: "8px",
                    color: "#1e40af",
                    marginBottom: "20px",
                }}>
                    {status}
                </div>
            )}

            {/* Debug Panel */}
            {logs.length > 0 && (
                <div style={{ marginBottom: "20px" }}>
                    <div
                        onClick={() => setShowDebug(!showDebug)}
                        style={{
                            padding: "10px 16px",
                            backgroundColor: "#1e293b",
                            color: "#e2e8f0",
                            borderRadius: showDebug ? "8px 8px 0 0" : "8px",
                            cursor: "pointer",
                            fontSize: "13px",
                            fontWeight: "bold",
                            display: "flex",
                            justifyContent: "space-between",
                        }}
                    >
                        <span>🔍 Debug Log ({logs.length})</span>
                        <span>{showDebug ? "▲" : "▼"}</span>
                    </div>
                    {showDebug && (
                        <div style={{
                            padding: "12px 16px",
                            backgroundColor: "#0f172a",
                            borderRadius: "0 0 8px 8px",
                            maxHeight: "300px",
                            overflowY: "auto",
                            fontFamily: "monospace",
                            fontSize: "12px",
                            lineHeight: "1.8",
                        }}>
                            {logs.map((log, i) => (
                                <div key={i} style={{ color: log.includes("❌") ? "#f87171" : log.includes("สำเร็จ") ? "#4ade80" : "#94a3b8" }}>
                                    {log}
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Debug Screenshot */}
                    {result?.debug?.screenshot && (
                        <div style={{ marginTop: "12px" }}>
                            <p style={{ fontSize: "13px", color: "#6b7280", marginBottom: "8px" }}>
                                📸 Playwright เห็นหน้านี้ (debug screenshot):
                            </p>
                            <img
                                src={result.debug.screenshot}
                                alt="Debug Screenshot"
                                style={{
                                    width: "100%",
                                    border: "2px solid #e5e7eb",
                                    borderRadius: "8px",
                                }}
                            />
                        </div>
                    )}
                </div>
            )}

            {/* Error */}
            {result?.error && (
                <div style={{
                    padding: "16px",
                    backgroundColor: "#fef2f2",
                    border: "1px solid #fecaca",
                    borderRadius: "8px",
                    color: "#dc2626",
                    marginBottom: "20px",
                }}>
                    ❌ {result.error}
                </div>
            )}

            {/* Summary */}
            {result?.success && result.posts && (
                <div style={{ marginBottom: "24px" }}>
                    <div style={{
                        padding: "16px",
                        backgroundColor: "#f0fdf4",
                        border: "1px solid #bbf7d0",
                        borderRadius: "8px",
                        color: "#166534",
                        marginBottom: "24px",
                        display: "flex",
                        gap: "24px",
                    }}>
                        <span>✅ <strong>{result.totalPosts}</strong> โพสต์</span>
                        <span>💬 <strong>{result.totalComments}</strong> คอมเมนต์</span>
                        <span>🖼️ <strong>{result.posts.reduce((s, p) => s + p.images.length, 0)}</strong> รูปภาพ</span>
                    </div>

                    {/* Posts */}
                    {result.posts.map((post) => (
                        <div
                            key={post.index}
                            style={{
                                border: "1px solid #e5e7eb",
                                borderRadius: "12px",
                                marginBottom: "20px",
                                overflow: "hidden",
                                boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
                            }}
                        >
                            {/* Post Header */}
                            <div
                                onClick={() => togglePost(post.index)}
                                style={{
                                    padding: "16px 20px",
                                    backgroundColor: "#f9fafb",
                                    cursor: "pointer",
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    borderBottom: expandedPosts.has(post.index) ? "1px solid #e5e7eb" : "none",
                                }}
                            >
                                <div>
                                    <span style={{ fontWeight: "bold", fontSize: "16px" }}>
                                        📄 โพสต์ #{post.index}
                                    </span>
                                    {post.author && (
                                        <span style={{ color: "#6b7280", marginLeft: "12px" }}>
                                            โดย {post.author}
                                        </span>
                                    )}
                                    {post.timestamp && (
                                        <span style={{ color: "#9ca3af", marginLeft: "12px", fontSize: "13px" }}>
                                            {post.timestamp}
                                        </span>
                                    )}
                                </div>
                                <div style={{ display: "flex", gap: "12px", fontSize: "13px", color: "#6b7280" }}>
                                    <span>🖼️ {post.images.length}</span>
                                    <span>💬 {post.comments.length}</span>
                                    <span>{expandedPosts.has(post.index) ? "▲" : "▼"}</span>
                                </div>
                            </div>

                            {/* Post Body (collapsible) */}
                            {expandedPosts.has(post.index) && (
                                <div style={{ padding: "20px" }}>
                                    {/* Caption */}
                                    {post.caption && (
                                        <div style={{ marginBottom: "20px" }}>
                                            <h4 style={{ margin: "0 0 8px 0", color: "#374151" }}>📝 แคปชั่น</h4>
                                            <div style={{
                                                padding: "14px 18px",
                                                backgroundColor: "#f9fafb",
                                                borderRadius: "8px",
                                                whiteSpace: "pre-wrap",
                                                lineHeight: "1.6",
                                                fontSize: "14px",
                                            }}>
                                                {post.caption}
                                            </div>
                                        </div>
                                    )}

                                    {!post.caption && (
                                        <p style={{ color: "#9ca3af", fontStyle: "italic", marginBottom: "20px" }}>
                                            (ไม่มีแคปชั่น)
                                        </p>
                                    )}

                                    {/* Images */}
                                    {post.images.length > 0 && (
                                        <div style={{ marginBottom: "20px" }}>
                                            <h4 style={{ margin: "0 0 8px 0", color: "#374151" }}>
                                                🖼️ รูปภาพ ({post.images.length})
                                            </h4>
                                            <div style={{
                                                display: "grid",
                                                gridTemplateColumns: post.images.length === 1 ? "1fr" : "repeat(auto-fill, minmax(280px, 1fr))",
                                                gap: "12px",
                                            }}>
                                                {post.images.map((img, idx) => (
                                                    <a key={idx} href={img} target="_blank" rel="noopener noreferrer">
                                                        <img
                                                            src={img}
                                                            alt={`Post ${post.index} Image ${idx + 1}`}
                                                            style={{
                                                                width: "100%",
                                                                borderRadius: "8px",
                                                                border: "1px solid #e5e7eb",
                                                                cursor: "pointer",
                                                            }}
                                                        />
                                                    </a>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Comments */}
                                    {post.comments.length > 0 && (
                                        <div>
                                            <h4 style={{ margin: "0 0 12px 0", color: "#374151" }}>
                                                💬 คอมเมนต์ ({post.comments.length})
                                            </h4>
                                            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                                                {post.comments.map((comment, idx) => (
                                                    <div
                                                        key={idx}
                                                        style={{
                                                            padding: "12px 16px",
                                                            backgroundColor: "#f3f4f6",
                                                            borderRadius: "8px",
                                                            fontSize: "14px",
                                                        }}
                                                    >
                                                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                                                            <strong style={{ color: "#1f2937" }}>
                                                                {comment.author || "ไม่ทราบชื่อ"}
                                                            </strong>
                                                            {comment.timestamp && (
                                                                <span style={{ color: "#9ca3af", fontSize: "12px" }}>
                                                                    {comment.timestamp}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div style={{ color: "#374151", lineHeight: "1.5", whiteSpace: "pre-wrap" }}>
                                                            {comment.text || "(ไม่มีข้อความ)"}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {post.comments.length === 0 && (
                                        <p style={{ color: "#9ca3af", fontStyle: "italic" }}>
                                            💬 ไม่มีคอมเมนต์ หรือไม่สามารถดึงได้
                                        </p>
                                    )}

                                    {/* Permalink */}
                                    {post.permalink && (
                                        <div style={{ marginTop: "16px", paddingTop: "12px", borderTop: "1px solid #e5e7eb" }}>
                                            <a
                                                href={post.permalink}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                style={{ color: "#2563eb", fontSize: "13px", textDecoration: "none" }}
                                            >
                                                🔗 ดูโพสต์ต้นฉบับบน Facebook
                                            </a>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </main>
    );
}
