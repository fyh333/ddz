import { execFile } from 'node:child_process';
import { platform } from 'node:os';

export type NotificationPermission = 'granted' | 'denied' | 'unknown';

export async function checkNotificationPermission(): Promise<NotificationPermission> {
  if (platform() !== 'darwin') return 'unknown';
  return new Promise(resolve => {
    const script = 'display notification "通知已启用" with title "DDZ"';
    execFile('osascript', ['-e', script], error => {
      resolve(error ? 'denied' : 'granted');
    });
  });
}

export function notify(title: string, message: string) {
  if (platform() === 'darwin') {
    execFile(
      'osascript',
      [
        '-e',
        `display notification ${quoteAppleScript(message)} with title ${quoteAppleScript(title)}`,
      ],
      () => {},
    );
    return;
  }
  if (platform() === 'win32') {
    const ps = [
      '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null',
      '$template = [Windows.UI.Notifications.ToastTemplateType]::ToastText02',
      '$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent($template)',
      `$texts = $xml.GetElementsByTagName("text")`,
      `$texts.Item(0).AppendChild($xml.CreateTextNode(${quotePowerShell(title)})) > $null`,
      `$texts.Item(1).AppendChild($xml.CreateTextNode(${quotePowerShell(message)})) > $null`,
      '$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)',
      '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("DDZ").Show($toast)',
    ].join(';');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps],
      () => {},
    );
  }
}

function quoteAppleScript(value: string) {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function quotePowerShell(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}
