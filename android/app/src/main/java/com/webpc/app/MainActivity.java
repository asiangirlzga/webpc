package com.webpc.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.OutputStream;
import java.security.SecureRandom;

/**
 * WebPC: a thin shell around the system WebView.
 *
 * The app always loads the live site (BuildConfig.START_URL), so every change you make on the website shows up here
 * automatically. Offline use is handled by the website itself: a service worker keeps a copy of the desktop and
 * the page keeps your files in the phone's local database and syncs them when the connection is back.
 * This class only has to provide a WebView with storage turned on, plus Back, Save-file, Print and link handling.
 */
public class MainActivity extends Activity {

    private static final int REQ_SAVE = 4101;
    private static final String OFFLINE_PAGE = "file:///android_asset/offline.html";

    private WebView web;
    private WebView printView;
    private String startHost;
    private final String token = makeToken();   // only the real page knows this, so other sites in the browser app cannot use the bridge
    private byte[] pendingBytes;
    private long lastBack;

    private static String makeToken() {
        byte[] b = new byte[18];
        new SecureRandom().nextBytes(b);
        return Base64.encodeToString(b, Base64.NO_WRAP | Base64.URL_SAFE | Base64.NO_PADDING);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        startHost = Uri.parse(BuildConfig.START_URL).getHost();

        web = new WebView(this);
        setContentView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);        // localStorage + IndexedDB: this is where offline files live
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " WebPCApp/" + BuildConfig.VERSION_NAME);

        CookieManager.getInstance().setAcceptCookie(true);

        web.addJavascriptInterface(new Bridge(), "WebPCNative");
        web.setWebViewClient(new Client());
        web.loadUrl(BuildConfig.START_URL);
    }

    private void toast(String m) {
        Toast.makeText(this, m, Toast.LENGTH_SHORT).show();
    }

    private void openExternal(Uri u) {
        String sc = u.getScheme();
        if (!("http".equals(sc) || "https".equals(sc) || "mailto".equals(sc) || "tel".equals(sc))) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            toast("No app can open this link");
        }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String scheme = u.getScheme();
            if ("webpc".equals(scheme)) {                 // the "Try again" button of the offline page
                v.loadUrl(BuildConfig.START_URL);
                return true;
            }
            if (!r.isForMainFrame()) return false;
            boolean isWeb = "http".equals(scheme) || "https".equals(scheme);
            if (isWeb && u.getHost() != null && u.getHost().equalsIgnoreCase(startHost)) return false;   // our own site stays inside the app
            openExternal(u);                               // everything else opens in the phone's browser
            return true;
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            CookieManager.getInstance().flush();
            if (url != null) {
                String h = Uri.parse(url).getHost();
                if (h != null && h.equalsIgnoreCase(startHost)) {
                    v.evaluateJavascript("window.__webpcToken='" + token + "';", null);
                }
            }
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            // Only happens when nothing is saved on the phone yet (first launch without internet).
            if (r.isForMainFrame()) v.loadUrl(OFFLINE_PAGE);
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            recreate();
            return true;
        }
    }

    /** What the web page can ask the phone to do. Every call must carry the secret token. */
    public class Bridge {
        @JavascriptInterface
        public void saveFile(String tok, final String name, final String mime, String base64) {
            if (!token.equals(tok) || base64 == null) return;
            final byte[] data;
            try {
                data = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingBytes = data;
                    Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType(mime == null || mime.length() == 0 ? "application/octet-stream" : mime);
                    i.putExtra(Intent.EXTRA_TITLE, name);
                    try {
                        startActivityForResult(i, REQ_SAVE);
                    } catch (ActivityNotFoundException e) {
                        pendingBytes = null;
                        toast("No file manager found to save the file");
                    }
                }
            });
        }

        @JavascriptInterface
        public void printHtml(String tok, final String html) {
            if (!token.equals(tok) || html == null) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    doPrint(html);
                }
            });
        }
    }

    private void doPrint(String html) {
        final WebView pv = new WebView(this);
        pv.getSettings().setJavaScriptEnabled(false);
        pv.getSettings().setAllowFileAccess(false);
        printView = pv;
        pv.setWebViewClient(new WebViewClient() {
            private boolean done;

            @Override
            public void onPageFinished(WebView v, String url) {
                if (done) return;
                done = true;
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                PrintDocumentAdapter adapter = v.createPrintDocumentAdapter("WebPC document");
                pm.print("WebPC document", adapter, new PrintAttributes.Builder().build());
            }
        });
        String page = "<!doctype html><html><head><meta charset=\"utf-8\"></head><body style=\"font:16px/1.5 sans-serif;margin:24px\">"
                + html + "</body></html>";
        pv.loadDataWithBaseURL("about:blank", page, "text/html", "UTF-8", null);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_SAVE) return;
        byte[] bytes = pendingBytes;
        pendingBytes = null;
        if (resultCode == RESULT_OK && data != null && data.getData() != null && bytes != null) {
            try {
                OutputStream out = getContentResolver().openOutputStream(data.getData());
                if (out != null) {
                    try {
                        out.write(bytes);
                    } finally {
                        out.close();
                    }
                    toast("Saved");
                }
            } catch (Exception e) {
                toast("Could not save the file");
            }
        }
    }

    @Override
    public void onBackPressed() {
        // Let the desktop close its start menu or top window first; press Back twice to leave the app.
        web.evaluateJavascript("(window.__webpcBack&&window.__webpcBack())?'1':'0'", value -> {
            if ("\"1\"".equals(value)) return;
            long now = System.currentTimeMillis();
            if (now - lastBack < 2000) {
                finish();
            } else {
                lastBack = now;
                toast("Press Back again to exit");
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        web.evaluateJavascript("window.dispatchEvent(new Event('webpc-resume'))", null);   // sync as soon as the app is opened again
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (printView != null) printView.destroy();
        web.destroy();
        super.onDestroy();
    }
}
