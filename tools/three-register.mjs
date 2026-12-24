// register() выполняется в отдельном потоке, поэтому хук передаётся ему адресом файла, а не import.meta.url этой проверки
import { register } from 'node:module';
register(new URL('./three-hook.mjs', import.meta.url).href);
