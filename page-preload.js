// Web sayfalarina eklenen kucuk uyumluluk katmani.
// Yalnizca Google giris sayfalarinda calisir; baska hicbir sitede hicbir sey degistirmez.
// Amac: Chromium tabanli gercek bir tarayici olarak Google'in "guvenli degil" engeline takilmamak.
const { webFrame } = require('electron');

if (/^(accounts|myaccount)\.google\.com$|^accounts\.youtube\.com$/.test(location.hostname)) {
  const patch = function () {
    try {
      const t0 = Date.now();

      // Chrome'da bulunan window.chrome nesnesi (Electron bunu bos birakir)
      if (!window.chrome) {
        Object.defineProperty(window, 'chrome', { value: {}, writable: true, configurable: true, enumerable: true });
      }
      const c = window.chrome;
      if (!c.app) {
        c.app = {
          isInstalled: false,
          InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
          RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
          getDetails() { return null; },
          getIsInstalled() { return false; },
          runningState() { return 'cannot_run'; },
        };
      }
      if (!c.runtime) {
        c.runtime = {
          OnInstalledReason: { CHROME_UPDATE: 'chrome_update', INSTALL: 'install', SHARED_MODULE_UPDATE: 'shared_module_update', UPDATE: 'update' },
          PlatformOs: { ANDROID: 'android', CROS: 'cros', LINUX: 'linux', MAC: 'mac', OPENBSD: 'openbsd', WIN: 'win' },
          connect() {},
          sendMessage() {},
        };
      }
      if (!c.csi) {
        c.csi = function () { return { startE: t0, onloadT: Date.now(), pageT: performance.now(), tran: 15 }; };
      }
      if (!c.loadTimes) {
        c.loadTimes = function () {
          return {
            requestTime: t0 / 1000, startLoadTime: t0 / 1000, commitLoadTime: t0 / 1000,
            finishDocumentLoadTime: 0, finishLoadTime: 0, firstPaintTime: 0, firstPaintAfterLoadTime: 0,
            navigationType: 'Other', wasFetchedViaSpdy: true, wasNpnNegotiated: true,
            npnNegotiatedProtocol: 'h2', wasAlternateProtocolAvailable: false, connectionInfo: 'h2',
          };
        };
      }

      // navigator.userAgentData icinden "Electron" markasini cikar (tarayici kimligiyle tutarli olsun)
      const ud = navigator.userAgentData;
      if (ud) {
        const clean = (a) => (a || []).filter((b) => !/electron/i.test(b.brand));
        const brands = clean(ud.brands);
        const orig = ud.getHighEntropyValues.bind(ud);
        const patched = {
          brands, mobile: ud.mobile, platform: ud.platform,
          getHighEntropyValues: (hints) => orig(hints).then((r) => {
            if (r.brands) r.brands = clean(r.brands);
            if (r.fullVersionList) r.fullVersionList = clean(r.fullVersionList);
            return r;
          }),
          toJSON: () => ({ brands, mobile: ud.mobile, platform: ud.platform }),
        };
        Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => patched, configurable: true });
      }
    } catch (err) { /* sayfayi bozma */ }
  };
  webFrame.executeJavaScript('(' + patch.toString() + ')()');
}
