import { useReactFlow, useStore, type XYPosition } from '@xyflow/react';
import { useEffect, useEffectEvent, useRef } from 'react';
import { newItemId } from '@/lib/ids';
import { isTextEntry } from '@/lib/text-entry';
import { CLIP_TYPE, copiedItems, parseClip, pastedItems } from './clipboard';
import { frameBoxes } from './placement';
import { isItemNode, type CanvasNode, type PositionedItem } from './to-flow';

/** Where the pointer last was over the canvas, in screen coordinates; the canvas centre at first. */
function usePointer(canvas: HTMLElement | null) {
  const pointer = useRef<XYPosition | undefined>(undefined);

  useEffect(() => {
    if (canvas === null) return;
    const bounds = canvas.getBoundingClientRect();
    pointer.current = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    const onPointerMove = (event: PointerEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
    };
    canvas.addEventListener('pointermove', onPointerMove);
    return () => {
      canvas.removeEventListener('pointermove', onPointerMove);
    };
  }, [canvas]);

  return pointer;
}

/**
 * Cmd+C copies the selected notes, text boxes and shapes to the system clipboard; Cmd+V pastes
 * them as new items centred on the pointer (D18). A text box being edited keeps its own.
 */
export function useClipboard(nodes: CanvasNode[], onPaste: (items: PositionedItem[]) => void) {
  const { screenToFlowPosition } = useReactFlow();
  const canvas = useStore((state) => state.domNode);
  const pointer = usePointer(canvas);

  const onCopy = useEffectEvent((event: ClipboardEvent) => {
    if (isTextEntry(event.target) || event.clipboardData === null) return;
    const items = copiedItems(nodes);
    if (items.length === 0) return;
    event.preventDefault();
    event.clipboardData.setData(CLIP_TYPE, JSON.stringify(items));
    event.clipboardData.setData('text/plain', items.map((item) => item.body).join('\n\n'));
  });

  const onPasteEvent = useEffectEvent((event: ClipboardEvent) => {
    const text = event.clipboardData?.getData(CLIP_TYPE);
    if (isTextEntry(event.target) || pointer.current === undefined || !text) return;
    const clip = parseClip(text);
    if (clip === undefined) return;
    event.preventDefault();
    onPaste(
      pastedItems(
        clip,
        screenToFlowPosition(pointer.current),
        frameBoxes(nodes.filter(isItemNode)),
        newItemId,
      ),
    );
  });

  useEffect(() => {
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPasteEvent);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('paste', onPasteEvent);
    };
  }, []);
}
