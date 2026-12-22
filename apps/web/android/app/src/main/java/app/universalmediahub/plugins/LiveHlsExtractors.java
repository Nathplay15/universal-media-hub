package app.universalmediahub.plugins;

import android.net.Uri;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.Format;
import androidx.media3.common.util.TimestampAdjuster;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.analytics.PlayerId;
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory;
import androidx.media3.exoplayer.hls.HlsExtractorFactory;
import androidx.media3.exoplayer.hls.HlsMediaChunkExtractor;
import androidx.media3.extractor.ExtractorInput;
import androidx.media3.extractor.text.SubtitleParser;

import java.io.IOException;
import java.util.List;
import java.util.Map;

/**
 * Chaînes en HLS : ExoPlayer jette le son AAC (ou l'image H.264) des morceaux quand la liste ne l'annonce pas
 * dans CODECS. Beaucoup de chaînes n'y écrivent que l'image : elles restaient muettes. On ne croit donc que
 * ce que contiennent vraiment les morceaux.
 */
@OptIn(markerClass = UnstableApi.class)
final class LiveHlsExtractors implements HlsExtractorFactory {
    private final DefaultHlsExtractorFactory real;

    LiveHlsExtractors(int tsFlags) {
        real = new DefaultHlsExtractorFactory(tsFlags, true);
    }

    @NonNull
    @Override
    public HlsMediaChunkExtractor createExtractor(@NonNull Uri uri, @NonNull Format format, @Nullable List<Format> captions, @NonNull TimestampAdjuster time,
            @NonNull Map<String, List<String>> responseHeaders, @NonNull ExtractorInput input, @NonNull PlayerId playerId) throws IOException {
        return real.createExtractor(uri, format.buildUpon().setCodecs(null).build(), captions, time, responseHeaders, input, playerId);
    }

    @NonNull
    @Override
    public HlsExtractorFactory setSubtitleParserFactory(@NonNull SubtitleParser.Factory f) {
        real.setSubtitleParserFactory(f);
        return this;
    }

    @NonNull
    @Override
    public HlsExtractorFactory experimentalParseSubtitlesDuringExtraction(boolean on) {
        real.experimentalParseSubtitlesDuringExtraction(on);
        return this;
    }

    @NonNull
    @Override
    public HlsExtractorFactory experimentalSetCodecsToParseWithinGopSampleDependencies(int codecs) {
        real.experimentalSetCodecsToParseWithinGopSampleDependencies(codecs);
        return this;
    }

    @NonNull
    @Override
    public Format getOutputTextFormat(@NonNull Format f) {
        return real.getOutputTextFormat(f);
    }
}
