package com.criminalrp.game;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

// Подключает оболочку до загрузки страницы: Capacitor вызывает load() раньше, чем открывает игру.
@CapacitorPlugin(name = "VxUpdate")
public class VxUpdatePlugin extends Plugin {
  @Override
  public void load() { new VxShell(getBridge()).attach(); }
}
