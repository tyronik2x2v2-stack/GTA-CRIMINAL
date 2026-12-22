package com.criminalrp.game;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "VxExit")
public class VxExitPlugin extends Plugin {
  @PluginMethod
  public void exitApp(PluginCall call) {
    call.resolve();
    getActivity().runOnUiThread(() -> getActivity().finishAndRemoveTask());
  }
}
