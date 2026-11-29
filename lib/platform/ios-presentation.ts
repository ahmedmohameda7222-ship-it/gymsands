// Presentation hint only: never use this to authorize features or data access.
// iPadOS desktop-mode Safari reports MacIntel with a multitouch screen.
export const iosPresentationBootstrapScript = `(() => {
  try {
    const { userAgent, platform, maxTouchPoints } = navigator;
    const isIOS = /iPhone|iPad|iPod/i.test(userAgent) ||
      (platform === "MacIntel" && maxTouchPoints > 1);
    if (isIOS) document.documentElement.dataset.plaivraPresentation = "ios";
  } catch {
    // Keep the existing web presentation if the hint is unavailable.
  }
})();`;
