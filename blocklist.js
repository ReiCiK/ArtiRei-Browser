// Bilinen reklam ve izleyici alan adlari. Alt alan adlari da otomatik eslesir.
const AD = `
doubleclick.net googlesyndication.com googleadservices.com googletagservices.com adservice.google.com
adnxs.com adsrvr.org advertising.com adform.net adition.com criteo.com criteo.net rubiconproject.com
pubmatic.com openx.net casalemedia.com smartadserver.com amazon-adsystem.com moatads.com 33across.com
yieldmo.com sharethrough.com media.net bidswitch.net contextweb.com lijit.com sovrn.com indexww.com
teads.tv taboola.com outbrain.com mgid.com revcontent.com zedo.com adroll.com serving-sys.com sizmek.com
adtech.com adsafeprotected.com doubleverify.com innovid.com spotxchange.com springserve.com tremorhub.com
undertone.com yieldlab.net improvedigital.com adhigh.net admixer.net bidtheatre.com triplelift.com
gumgum.com kargo.com conversantmedia.com emxdigital.com adtelligent.com richaudience.com onetag-sys.com
ads.yahoo.com gemini.yahoo.com popads.net popcash.net propellerads.com exoclick.com juicyads.com
trafficjunky.com adsterra.com
`;
const TRACKER = `
google-analytics.com analytics.google.com stats.g.doubleclick.net hotjar.com hotjar.io mixpanel.com
segment.io segment.com amplitude.com fullstory.com mouseflow.com crazyegg.com quantserve.com quantcount.com
scorecardresearch.com chartbeat.com chartbeat.net clarity.ms bat.bing.com px.ads.linkedin.com snap.licdn.com
analytics.twitter.com ads-twitter.com analytics.tiktok.com mc.yandex.ru mc.yandex.com bluekai.com krxd.net
demdex.net omtrdc.net everesttech.net 2o7.net agkn.com rlcdn.com exelator.com tapad.com bkrtx.com
mathtag.com turn.com ml314.com addthis.com sharethis.com hs-analytics.net track.hubspot.com heap.io
heapanalytics.com inspectlet.com luckyorange.com statcounter.com cloudflareinsights.com
`;
const toSet = (s) => new Set(s.split(/\s+/).filter(Boolean));
module.exports = { AD_HOSTS: toSet(AD), TRACKER_HOSTS: toSet(TRACKER) };
