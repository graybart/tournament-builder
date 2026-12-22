"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { BlockContent } from "@/lib/homeBlocks";
import { cn } from "@/lib/utils";

/**
 * Organizer-written text: Markdown (rendered as safe HTML: no raw HTML, only http/mailto links),
 * or advanced HTML + CSS shown in a sandboxed frame where scripts can't run.
 */
export function RichContent({ content, className }: { content: BlockContent; className?: string }) {
  if (content.format === "html") return <SandboxedHtml html={content.body} className={className} />;
  return <Markdown text={content.body} className={className} />;
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 leading-relaxed break-words",
        "[&_h1]:text-xl [&_h1]:font-bold [&_h2]:text-lg [&_h2]:font-bold [&_h3]:font-bold",
        "[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5",
        "[&_a]:font-semibold [&_a]:text-link [&_a]:underline [&_a]:underline-offset-2",
        "[&_img]:inline-block [&_img]:max-h-40 [&_img]:max-w-full [&_img]:rounded-md",
        "[&_blockquote]:border-l-4 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground",
        "[&_table]:w-full [&_table]:text-sm [&_td]:border-b [&_td]:py-1 [&_th]:border-b [&_th]:py-1 [&_th]:text-left",
        "[&_hr]:my-2 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1",
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          // eslint-disable-next-line @next/next/no-img-element -- organizer-supplied images, any host
          img: ({ src, alt }) => <img src={typeof src === "string" ? src : undefined} alt={alt ?? ""} loading="lazy" />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

/**
 * HTML + CSS in an iframe with no script permission (and a CSP that blocks scripts), sized to
 * its content. Links open in a new tab. Text colour and font follow the site's theme.
 */
export function SandboxedHtml({ html, className }: { html: string; className?: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(80);
  const [theme, setTheme] = useState({ fg: "#111", link: "#1a5dab", font: "system-ui, sans-serif" });

  useEffect(() => {
    const cs = getComputedStyle(document.body);
    setTheme({ fg: cs.color, link: getComputedStyle(document.documentElement).getPropertyValue("--link").trim() || "#1a5dab", font: cs.fontFamily });
  }, []);

  const doc = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; frame-src 'none'">
<base target="_blank">
<style>html,body{margin:0;padding:0;background:transparent;color:${theme.fg};font-family:${theme.font};line-height:1.5;overflow-wrap:anywhere}a{color:${theme.link}}img{max-width:100%;height:auto}</style>
</head><body>${html}</body></html>`;

  useEffect(() => {
    const f = ref.current;
    if (!f) return;
    let ro: ResizeObserver | null = null;
    const measure = () => {
      const d = f.contentDocument;
      if (d?.documentElement) setHeight(Math.min(4000, Math.max(20, d.documentElement.scrollHeight)));
    };
    const onLoad = () => {
      measure();
      const body = f.contentDocument?.body;
      if (body && typeof ResizeObserver !== "undefined") {
        ro = new ResizeObserver(measure);
        ro.observe(body);
      }
      // Images load later and change the height.
      f.contentDocument?.querySelectorAll("img").forEach((img) => img.addEventListener("load", measure));
    };
    f.addEventListener("load", onLoad);
    return () => {
      f.removeEventListener("load", onLoad);
      ro?.disconnect();
    };
  }, [doc]);

  return (
    <iframe
      ref={ref}
      title="Event content"
      srcDoc={doc}
      // No allow-scripts: nothing in the organizer's HTML can run. Same-origin only so the page can measure its height.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      className={cn("block w-full border-0", className)}
      style={{ height }}
    />
  );
}
