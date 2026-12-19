package com.amazon.kindle.kindlet;

import java.awt.Container;
import java.io.File;

/**
 * Compile-time KDK 1.0 KindletContext stub (excluded from runtime .azw2).
 */
public interface KindletContext {
    Container getRootContainer();
    File getHomeDirectory();
    void setSubTitle(String title);
}
