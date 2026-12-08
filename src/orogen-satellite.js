import { paintFinished } from "../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { heightLutOf } from "../vendor/world-orogen/full/v2/js/evolution/looks.js";
import { finishedClimateColor, SATELLITE_RELIEF_EXAGGERATION } from "../vendor/world-orogen/full/v2/js/evolution/climate-view.js";
import { prepareSatellite, satelliteReady } from "../vendor/world-orogen/full/v2/js/evolution/sat-style.js";

const yieldFrame = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Paint the same finished Satellite layer used by Orogen's Evolution view into an
 * existing ImageData-backed texture. The finish is deliberately supplied by the
 * caller so the exact same renderer serves live generation and archived snapshots.
 */
export async function paintOrogenSatelliteInto(finished, texture, options = {}) {
    if (!finished?.raster?.heightM || !finished?.climate?.raster?.sat) {
        throw new Error("The finished Orogen moment is missing its native Satellite inputs.");
    }
    if (!texture?.width || !texture?.image?.data) {
        throw new Error("The Orogen Satellite target texture is invalid.");
    }

    const season = options.season || "year";
    const climateRaster = finished.climate.raster;
    let loops = 0;

    while (!satelliteReady(climateRaster, season)) {
        const ready = prepareSatellite(
            climateRaster,
            season,
            finished.raster.heightM,
            finished.raster.w,
            finished.rivers,
            finished.raster.water,
            finished.raster,
            options.budgetMs ?? 18
        );
        loops++;

        if (options.onProgress && loops % 8 === 0) {
            options.onProgress(Math.min(0.96, loops / 80), "Styling Orogen's finished Satellite surface…");
        }
        if (!ready) await yieldFrame();
        if (loops > 5000) {
            throw new Error("Orogen Satellite styling exceeded its processing limit.");
        }
    }

    const palette = heightLutOf("natural");
    const colorAt = finishedClimateColor(
        "satellite",
        season,
        finished.climate,
        texture.width,
        palette,
        finished
    );

    paintFinished(finished.raster, texture, palette, {
        lakes: true,
        shaded: true,
        exaggeration: options.exaggeration ?? 20 * SATELLITE_RELIEF_EXAGGERATION,
        colorAt,
        keep: false
    });

    return texture.image.data;
}
