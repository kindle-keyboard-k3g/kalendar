package org.k4.kindlet;

import com.amazon.kindle.kindlet.AbstractKindlet;
import com.amazon.kindle.kindlet.KindletContext;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Container;
import java.awt.Font;
import java.awt.Label;
import java.io.File;
import java.io.FileWriter;
import java.io.IOException;
import java.lang.reflect.Method;
import java.security.AllPermission;
import java.security.PermissionCollection;
import java.security.ProtectionDomain;
import java.util.HashMap;
import java.util.Map;

/**
 * KDK 1.0 Kindlet wrapper (ADR 0001 Option A) launching the native k4-kindler binary.
 */
public class K4Kindlet extends AbstractKindlet {
    private static final String LOG_DIR = "/mnt/us/k4/logs";
    private static final String KINDLET_LOG = "/mnt/us/k4/logs/kindlet.log";
    private static final String PRIMARY_RUNNER_SCRIPT = "/mnt/us/k4/bin/run-k4.sh";
    private static final String FALLBACK_RUNNER_SCRIPT = "/mnt/us/extensions/k4/run-k4.sh";

    private KindletContext context;
    private volatile Process childProcess;
    private volatile boolean stopping;
    private Thread runnerThread;

    public void create(KindletContext ctx) {
        this.context = ctx;
        try {
            ctx.setSubTitle("k4 Painel Familiar");
            Container root = ctx.getRootContainer();
            if (root != null) {
                root.setBackground(Color.white);
                root.setForeground(Color.black);
                root.setLayout(new BorderLayout());
                Label label = new Label("Iniciando k4 Painel Familiar...", Label.CENTER);
                label.setFont(new Font("SansSerif", Font.BOLD, 20));
                root.add(label, BorderLayout.CENTER);
                root.validate();
            }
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
        try {
            Class cmdClass = Class.forName("ixtab.jailbreak.backend.commands.JailBreakCommand");
            Method execMethod = cmdClass.getMethod("execute", new Class[] { Object.class });

            Map policyReq = new HashMap();
            policyReq.put("command", "policy");
            policyReq.put("policy.replaceWith", Boolean.TRUE);
            Map policyRes = (Map) execMethod.invoke(null, new Object[] { policyReq });
            Object policy = policyRes.get("policy");

            Map domReq = new HashMap();
            domReq.put("command", "protectionDomain");
            domReq.put("protectionDomain.class", K4Kindlet.class);
            Map domRes = (Map) execMethod.invoke(null, new Object[] { domReq });
            ProtectionDomain pd = (ProtectionDomain) domRes.get("protectionDomain");

            if (policy != null && pd != null) {
                Method getAdd = policy.getClass().getMethod("getAdditionalPermissions", new Class[] { ProtectionDomain.class });
                PermissionCollection perms = (PermissionCollection) getAdd.invoke(policy, new Object[] { pd });
                if (perms != null) {
                    perms.add(new AllPermission());
                }
            }
        } catch (Throwable err) {
            log("Jailbreak bridge skipped or unavailable: " + err.toString());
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
        FileWriter writer = null;
        try {
            ensureLogDirectory();
            writer = new FileWriter(KINDLET_LOG, true);
            writer.write(String.valueOf(System.currentTimeMillis()));
            writer.write(" ");
            writer.write(message);
            writer.write("\n");
            writer.flush();
        } catch (IOException ignored) {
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
