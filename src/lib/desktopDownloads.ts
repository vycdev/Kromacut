export type DesktopSystem = 'mac' | 'windows' | 'linux';

export interface DesktopDownload {
    id: 'appleSilicon' | 'intelMac' | 'windows' | 'offlineInstaller' | 'appImage' | 'deb' | 'rpm';
    href: string;
}

/** The visitor's desktop system, or null where the desktop app has no build, as on phones. */
export function detectDesktopSystem({
    userAgent,
    maxTouchPoints,
}: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): DesktopSystem | null {
    if (/Android|iPhone|iPad|iPod|CrOS|Mobile/.test(userAgent)) return null;
    // An iPad calls itself a Mac to get desktop sites.
    if (/Macintosh/.test(userAgent)) return maxTouchPoints > 1 ? null : 'mac';
    if (/Windows NT/.test(userAgent)) return 'windows';
    if (/Linux (?!aarch64|arm)/.test(userAgent)) return 'linux';
    return null;
}

/** The release's files for a system, the usual one first. Names as in `release.yml`. */
export function desktopDownloads(system: DesktopSystem, version: string): DesktopDownload[] {
    const base = `https://github.com/vycdev/Kromacut/releases/download/v${version}`;
    const files: Record<DesktopSystem, [DesktopDownload['id'], string][]> = {
        mac: [
            ['appleSilicon', `Kromacut_${version}_aarch64.dmg`],
            ['intelMac', `Kromacut_${version}_x64.dmg`],
        ],
        windows: [
            ['windows', `Kromacut_${version}_x64-setup.exe`],
            ['offlineInstaller', `Kromacut_${version}_windows_x64_offline-setup.exe`],
        ],
        linux: [
            ['appImage', `Kromacut_${version}_amd64.AppImage`],
            ['deb', `Kromacut_${version}_amd64.deb`],
            ['rpm', `Kromacut-${version}-1.x86_64.rpm`],
        ],
    };
    return files[system].map(([id, name]) => ({ id, href: `${base}/${name}` }));
}
