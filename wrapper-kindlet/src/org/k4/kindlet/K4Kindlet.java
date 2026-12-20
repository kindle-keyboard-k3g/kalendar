package org.k4.kindlet;

import com.amazon.kindle.kindlet.AbstractKindlet;
import com.amazon.kindle.kindlet.KindletContext;
import java.io.File;
import java.io.FileWriter;
import java.io.IOException;
import java.security.AllPermission;
import ixtab.jailbreak.Jailbreak;

/**
 * KDK 1.0 Kindlet wrapper (ADR 0001 Option A) launching the native k4-kindler binary.
 */
public class K4Kindlet extends AbstractKindlet {
    private static final String LOG_DIR = "/mnt/us/k4/logs";
    private static final String KINDLET_LOG = "/mnt/us/k4/logs/kindlet.log";
    private static final String PRIMARY_RUNNER_SCRIPT = "/mnt/us/k4/bin/run-k4.sh";
    private static final String FALLBACK_RUNNER_SCRIPT = "/mnt/us/extensions/k4/run-k4.sh";

    private volatile Process childProcess;
    private volatile boolean stopping;
    private Thread runnerThread;
    private File fallbackLog;

    public void create(KindletContext ctx) {
        try {
            fallbackLog = new File(ctx.getHomeDirectory(), "kindlet.log");
            ctx.setSubTitle("Iniciando...");
        } catch (Throwable ignored) {
        }
    }

    public void start() {
        stopping = false;
        if (runnerThread != null && runnerThread.isAlive()) {
            return;
        }
        runnerThread = new Thread(new Runnable() {
            public void run() {
                launchNativeClient();
            }
        }, "k4-native-launcher");
        runnerThread.start();
    }

    public void stop() {
        stopping = true;
        terminateChild();
        restoreKindleUi();
    }

    public void destroy() {
        stopping = true;
        terminateChild();
        restoreKindleUi();
    }

    private String resolveRunnerScript() {
        File primary = new File(PRIMARY_RUNNER_SCRIPT);
        if (primary.exists() && primary.isFile()) {
            return PRIMARY_RUNNER_SCRIPT;
        }
        File fallback = new File(FALLBACK_RUNNER_SCRIPT);
        if (fallback.exists() && fallback.isFile()) {
            return FALLBACK_RUNNER_SCRIPT;
        }
        return null;
    }

    private void launchNativeClient() {
        try {
            grantAllPermissions();
            ensureLogDirectory();
            String runnerScript = resolveRunnerScript();
            if (runnerScript == null) {
                log("Missing native runner script (" + PRIMARY_RUNNER_SCRIPT + " or " + FALLBACK_RUNNER_SCRIPT + ")");
                return;
            }
            log("Starting native runner: " + runnerScript);
            String shellCmd = "mkdir -p " + LOG_DIR
                + " && exec " + runnerScript
                + " --kindlet </dev/null >>" + LOG_DIR + "/kindler.log 2>&1";
            String[] cmd = new String[] { "/bin/sh", "-c", shellCmd };
            Process proc = Runtime.getRuntime().exec(cmd);
            childProcess = proc;
            closeQuietly(proc.getOutputStream());
            closeQuietly(proc.getInputStream());
            closeQuietly(proc.getErrorStream());
            int exitCode = proc.waitFor();
            log("Native runner exited with code " + exitCode);
        } catch (Throwable err) {
            log("Native launch failed: " + err.toString());
        } finally {
            childProcess = null;
            restoreKindleUi();
        }
    }

    private void terminateChild() {
        Process proc = childProcess;
        if (proc != null) {
            try {
                proc.destroy();
            } catch (Throwable ignored) {
            }
        }
    }

    private void restoreKindleUi() {
        try {
            String[] cmd = new String[] {
                "/bin/sh", "-c",
                "killall -CONT cvm >/dev/null 2>&1 || true"
            };
            Process proc = Runtime.getRuntime().exec(cmd);
            closeQuietly(proc.getOutputStream());
            closeQuietly(proc.getInputStream());
            closeQuietly(proc.getErrorStream());
        } catch (Throwable ignored) {
        }
    }

    private void grantAllPermissions() {
        Jailbreak jailbreak = new Jailbreak();
        if (!jailbreak.isAvailable() || !jailbreak.enable()
            || !jailbreak.getContext().requestPermission(new AllPermission())) {
            throw new SecurityException("Kindlet jailbreak permission unavailable");
        }
    }

    private void ensureLogDirectory() {
        try {
            File dir = new File(LOG_DIR);
            if (!dir.exists()) {
                dir.mkdirs();
            }
        } catch (Throwable ignored) {
        }
    }

    private void log(String message) {
        if (writeLog(new File(KINDLET_LOG), message)) {
            return;
        }
        if (fallbackLog != null) {
            writeLog(fallbackLog, message);
        }
    }

    private boolean writeLog(File file, String message) {
        FileWriter writer = null;
        try {
            writer = new FileWriter(file, true);
            writer.write(String.valueOf(System.currentTimeMillis()));
            writer.write(" ");
            writer.write(message);
            writer.write("\n");
            writer.flush();
            return true;
        } catch (IOException ignored) {
            return false;
        } catch (SecurityException ignored) {
            return false;
        } finally {
            if (writer != null) {
                try {
                    writer.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    private static void closeQuietly(java.io.InputStream stream) {
        if (stream != null) {
            try {
                stream.close();
            } catch (IOException ignored) {
            }
        }
    }

    private static void closeQuietly(java.io.OutputStream stream) {
        if (stream != null) {
            try {
                stream.close();
            } catch (IOException ignored) {
            }
        }
    }
}
