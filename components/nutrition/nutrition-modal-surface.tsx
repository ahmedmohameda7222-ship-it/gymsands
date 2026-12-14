"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useState, type MouseEvent, type ReactNode } from "react";
import { useIosMobilePresentation } from "@/lib/platform/use-ios-mobile-presentation";

type NutritionModalSurfaceProps = {
  label: string;
  labelledBy?: string;
  onClose: () => void;
  children: ReactNode;
  dir?: "ltr" | "rtl";
  outerClassName: string;
  panelClassName: string;
  panelTag?: "div" | "section" | "aside";
  legacyDialogAt?: "outer" | "panel";
  dismissOnBackdrop?: boolean;
  kind?: "sheet" | "drawer" | "logger";
};

// Keep the existing desktop/Android DOM and presentation. Compact iOS uses
// the same content and close handler inside the project's Radix modal layer.
export function NutritionModalSurface({
  label, labelledBy, onClose, children, dir, outerClassName, panelClassName,
  panelTag: Panel = "div", legacyDialogAt = "outer", dismissOnBackdrop = false,
  kind = "sheet",
}: NutritionModalSurfaceProps) {
  const ios = useIosMobilePresentation();
  const [focusOrigin] = useState<HTMLElement | null>(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement : null
  );
  const legacyName = labelledBy ? { "aria-labelledby": labelledBy } : { "aria-label": label };
  const backdropClick = dismissOnBackdrop ? (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  } : undefined;
  const panel = (
    <Panel
      data-ios-nutrition-panel
      className={panelClassName}
      {...(!ios && legacyDialogAt === "panel" ? { role: "dialog", "aria-modal": true, ...legacyName } : {})}
    >
      {children}
    </Panel>
  );

  if (!ios) {
    return (
      <div
        dir={dir}
        className={outerClassName}
        onMouseDown={backdropClick}
        {...(legacyDialogAt === "outer" ? { role: "dialog", "aria-modal": true, ...legacyName } : { role: "presentation" })}
      >
        {panel}
      </div>
    );
  }

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[100] bg-transparent" />
        <DialogPrimitive.Content
          dir={dir}
          className={outerClassName}
          data-ios-nutrition-modal={kind}
          aria-modal="true"
          aria-label={label}
          aria-describedby={undefined}
          onMouseDown={backdropClick}
          onPointerDownOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (focusOrigin?.isConnected && focusOrigin !== document.body) focusOrigin.focus({ preventScroll: true });
          }}
        >
          <DialogPrimitive.Title asChild><span className="sr-only">{label}</span></DialogPrimitive.Title>
          {panel}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
