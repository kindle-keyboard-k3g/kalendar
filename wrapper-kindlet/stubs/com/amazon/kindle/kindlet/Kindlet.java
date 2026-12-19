package com.amazon.kindle.kindlet;

/**
 * Compile-time KDK 1.0 Kindlet lifecycle stub (excluded from runtime .azw2).
 */
public interface Kindlet {
    void create(KindletContext context);
    void start();
    void stop();
    void destroy();
}
