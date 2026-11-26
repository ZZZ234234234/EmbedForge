/**
 * @file    app.h
 * @brief   应用层接口（骨架默认实现：PC13 心跳灯）
 * @note    AI 会按需求重写 app.c / app.h，但必须保留 app_init() / app_loop() 两个入口，
 *          main.c 不需要改动即可链接通过。
 */
#ifndef APP_H
#define APP_H

/** 应用初始化：外设 GPIO / 时钟 / 中断配置，在 main() 的 while 循环之前调用一次 */
void app_init(void);

/** 应用主循环：由 main() 的 while(1) 反复调用；耗时逻辑请用非阻塞状态机，不要在这里长延时 */
void app_loop(void);

#endif /* APP_H */
