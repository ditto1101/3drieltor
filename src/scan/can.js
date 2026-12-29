// The iPhone app around this page (ios/) has a LiDAR scanner. Everywhere else none of this exists and rooms are built from photos.
export const bridge = () => (globalThis.phoneScanner?.lidar ? globalThis.webkit?.messageHandlers?.scanner : null) ?? null;
export const canScan = () => !!bridge();
