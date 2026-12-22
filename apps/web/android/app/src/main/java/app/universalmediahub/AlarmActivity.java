package app.universalmediahub;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextClock;
import android.widget.TextView;

import java.lang.ref.WeakReference;

import app.universalmediahub.plugins.AlarmService;

/** Écran du réveil, par-dessus l'écran verrouillé : l'heure, arrêter, dix minutes de plus */
public class AlarmActivity extends Activity {
    private static WeakReference<AlarmActivity> open = new WeakReference<>(null);

    public static void closeIfOpen() {
        AlarmActivity a = open.get();
        if (a != null) a.finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        open = new WeakReference<>(this);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        float dp = getResources().getDisplayMetrics().density;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding((int) (32 * dp), 0, (int) (32 * dp), 0);
        box.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{0xFF1A1035, 0xFF07070C}));

        TextClock clock = new TextClock(this);
        clock.setTextSize(84);
        clock.setTextColor(Color.WHITE);
        clock.setGravity(Gravity.CENTER);
        box.addView(clock);

        TextView title = new TextView(this);
        title.setText(getIntent().getStringExtra("title"));
        title.setTextSize(18);
        title.setTextColor(0xCCFFFFFF);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        box.addView(button(getIntent().getStringExtra("snooze"), 0xFF26263A, dp, AlarmService.SNOOZE), wide(dp, 56));
        Button stop = button(getIntent().getStringExtra("stop"), 0xFF7C5CFF, dp, AlarmService.STOP);
        box.addView(stop, wide(dp, 14));
        setContentView(box);
        stop.requestFocus();
    }

    private LinearLayout.LayoutParams wide(float dp, int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams((int) (280 * dp), (int) (60 * dp));
        p.topMargin = (int) (top * dp);
        return p;
    }

    private Button button(String label, int color, float dp, String action) {
        Button b = new Button(this);
        b.setText(label);
        b.setTextColor(Color.WHITE);
        b.setTextSize(18);
        b.setAllCaps(false);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(30 * dp);
        b.setBackground(bg);
        b.setOnFocusChangeListener((View v, boolean on) -> bg.setStroke(on ? (int) (3 * dp) : 0, Color.WHITE));
        b.setOnClickListener((v) -> {
            startService(new Intent(this, AlarmService.class).setAction(action));
            finish();
        });
        return b;
    }

    @Override
    protected void onDestroy() {
        if (open.get() == this) open.clear();
        super.onDestroy();
    }
}
