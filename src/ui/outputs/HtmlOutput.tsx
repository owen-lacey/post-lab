import { useEffect, useRef } from 'react';
import { frameHeight } from './frame-height';

/**
 * An `.html` output in an `allow-scripts`-only sandbox, so it has an opaque origin and cannot
 * reach post-lab's API (D12). A page that posts a frame-height message sets the frame's height;
 * any other page keeps the default height (D28).
 */
export function HtmlOutput({ url, title }: { url: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const element = frame.current;
      if (element === null || event.source !== element.contentWindow) return;
      const height = frameHeight(event.data);
      if (height === undefined) return;
      // The page reports its content height; the frame's border sits outside that.
      const border = element.offsetHeight - element.clientHeight;
      element.style.height = `${String(height + border)}px`;
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, []);

  return (
    <iframe
      ref={frame}
      src={url}
      title={title}
      sandbox="allow-scripts"
      className="h-96 w-full rounded-md border"
    />
  );
}
