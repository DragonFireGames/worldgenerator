import { CLOUDS, cloudFields, cloudStorms, cloudVolumeGrid } from "../vendor/world-orogen/full/v2/js/view/clouds.js";

function seedNumber(value) {
    if (Number.isFinite(Number(value))) return Number(value) | 0;
    let h = 2166136261;
    for (const ch of String(value ?? "world")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return h | 0;
}

self.onmessage = ({ data }) => {
    const { id, season = "year", seed, climate } = data;
    try {
        const C = {
            P: { [season]: climate.P },
            T: { [season]: climate.T },
            Tsea: { [season]: climate.Tsea || climate.T },
            slp: { [season]: climate.slp },
            u: { [season]: climate.u },
            v: { [season]: climate.v },
            upwelling: { [season]: climate.upwelling },
            sstAnom: { [season]: climate.sstAnom },
            seaIce: { [season]: climate.seaIce },
            itcz: { [season]: climate.itcz },
            sea: climate.sea
        };
        const fields = cloudFields(C, season);
        // Keep the climate-derived decks, but avoid an almost continuous tropical
        // blanket. Convective cover is deliberately the most selective; real storm
        // systems are added separately below and remain locally dense.
        const sea = C.sea;
        const oceanScale = [0.52, 0.36, 0.52, 0.32];
        const landScale = [0.10, 0.15, 0.18, 0.10];
        for (let i = 0; i < fields.w * fields.h; i++) {
            const scale = sea && sea[i] === 1 ? oceanScale : landScale;
            const o = 4 * i;
            for (let k = 0; k < 4; k++) fields.cover[o + k] = Math.round(fields.cover[o + k] * scale[k]);
        }
        const storms = cloudStorms(seedNumber(seed), C, season, {
            ...CLOUDS,
            storms: 10,
            tropical: 4,
            weatherAmp: 0.62,
            stormCover: 0.12
        });
        const K = {
            ...CLOUDS,
            storms: 10,
            tropical: 4,
            weatherAmp: 0.62,
            stormCover: 0.12
        };
        const result = cloudVolumeGrid(fields, storms, 768, K, 768, progress => {
            self.postMessage({ type: "progress", id, progress, message: "Building wind-shaped cloud volumes…" });
        });
        self.postMessage({
            type: "done", id, width: result.w, height: result.h, layers: result.layers,
            storms: storms.length
        }, [result.layers.buffer]);
    } catch (error) {
        self.postMessage({ type: "error", id, message: error?.message || String(error) });
    }
};
