package app.universalmediahub.plugins;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.TextRecognizerOptionsInterface;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions;
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

/** Texte écrit dans une image (bulles de manga), lu sur l'appareil par Google Play services */
@CapacitorPlugin(name = "Ocr")
public class OcrPlugin extends Plugin {
    private TextRecognizer reader;
    private String current = "";

    private TextRecognizer reader(String script) {
        if (reader != null && current.equals(script)) return reader;
        if (reader != null) reader.close();
        TextRecognizerOptionsInterface o;
        if ("ja".equals(script)) o = new JapaneseTextRecognizerOptions.Builder().build();
        else if ("zh".equals(script)) o = new ChineseTextRecognizerOptions.Builder().build();
        else if ("ko".equals(script)) o = new KoreanTextRecognizerOptions.Builder().build();
        else o = TextRecognizerOptions.DEFAULT_OPTIONS;
        current = script;
        reader = TextRecognition.getClient(o);
        return reader;
    }

    @PluginMethod
    public void read(PluginCall call) {
        byte[] jpeg = Base64.decode(call.getString("image", ""), Base64.DEFAULT);
        String script = call.getString("script", "latin");
        Bitmap b = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length);
        if (b == null) {
            call.reject("image");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                reader(script).process(InputImage.fromBitmap(b, 0))
                        .addOnSuccessListener(t -> call.resolve(blocks(t)))
                        // Le modèle s'installe au premier usage : l'app réessaie
                        .addOnFailureListener(e -> call.reject(e instanceof MlKitException && ((MlKitException) e).getErrorCode() == MlKitException.UNAVAILABLE ? "model" : String.valueOf(e.getMessage())));
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    private static JSObject blocks(Text t) {
        JSArray l = new JSArray();
        for (Text.TextBlock b : t.getTextBlocks()) {
            Rect r = b.getBoundingBox();
            if (r == null) continue;
            JSObject o = new JSObject();
            o.put("text", b.getText());
            o.put("lines", b.getLines().size());
            o.put("x", r.left);
            o.put("y", r.top);
            o.put("w", r.width());
            o.put("h", r.height());
            l.put(o);
        }
        JSObject o = new JSObject();
        o.put("blocks", l);
        return o;
    }

    @Override
    protected void handleOnDestroy() {
        if (reader != null) reader.close();
        reader = null;
    }
}
