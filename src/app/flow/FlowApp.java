package app.flow;

import android.app.Application;

/** Gives background components (receivers, services) a context to wake the engine with, before any screen exists. */
public class FlowApp extends Application {
    @Override public void onCreate() { super.onCreate(); NativeLog.init(this); Events.init(this); }
}
