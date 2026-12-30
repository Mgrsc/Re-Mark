import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  imports: false,
  modules: ['@wxt-dev/module-react'],
  vite: ({ mode }) => ({
    css: {
      transformer: 'lightningcss'
    },
    build: {
      sourcemap: mode === 'development'
    }
  }),
  manifest: ({ browser, manifestVersion }) => {
    const isFirefox = browser === 'firefox';
    const permissions = ['storage', 'unlimitedStorage', 'bookmarks', 'notifications', 'alarms'];
    if (!isFirefox) {
      permissions.push('favicon');
    }

    const commandKey = manifestVersion === 2 ? '_execute_browser_action' : '_execute_action';
    const actionKey = manifestVersion === 2 ? 'browser_action' : 'action';
    const iconMap = {
      '16': 'icon/16.png',
      '32': 'icon/32.png',
      '48': 'icon/48.png',
      '128': 'icon/128.png'
    };

    return {
      name: 'Re:Mark',
      description: '__MSG_extensionDescription__',
      default_locale: 'en',
      permissions,
      host_permissions: [
        'https://api.github.com/*',
        'https://gist.githubusercontent.com/*'
      ],
      omnibox: {
        keyword: 'rm'
      },
      commands: {
        [commandKey]: {
          suggested_key: {
            default: 'Alt+Shift+B',
            mac: 'Alt+Shift+B'
          },
          description: 'Open Re:Mark quick bookmark search and sync'
        }
      },
      icons: iconMap,
      [actionKey]: {
        default_icon: iconMap
      },
      ...(isFirefox
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'remark@bookmarks.sync',
                strict_min_version: '109.0'
              }
            }
          }
        : {})
    };
  }
});
