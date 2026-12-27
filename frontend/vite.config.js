import { defineConfig } from 'vite';

// Не превращаем max-width в range-синтаксис media queries: старые WebView
// и доступный проверочный Chrome 101 должны применять компактную раскладку.
export default defineConfig({ build: { target: ['chrome101', 'safari15'], cssTarget: ['chrome101', 'safari15'] } });
