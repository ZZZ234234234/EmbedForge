/**
 * @file    app.c
 * @brief   应用层骨架默认实现：PC13（BluePill 板载 LED，低电平点亮）每 500ms 翻转一次
 * @note    这是 --skeleton-only 离线模式下可直接编译烧录的占位实现；
 *          AI 生成业务代码时会整体覆盖本文件，请把真正的业务逻辑写在这里。
 */
#include "main.h"
#include "app.h"

#define APP_LED_PORT GPIOC
#define APP_LED_PIN  GPIO_PIN_13
#define APP_BLINK_MS 500U

void app_init(void)
{
  GPIO_InitTypeDef gpio = {0};

  __HAL_RCC_GPIOC_CLK_ENABLE();

  gpio.Pin = APP_LED_PIN;
  gpio.Mode = GPIO_MODE_OUTPUT_PP;
  gpio.Pull = GPIO_NOPULL;
  gpio.Speed = GPIO_SPEED_FREQ_LOW;
  HAL_GPIO_Init(APP_LED_PORT, &gpio);

  /* 低电平点亮：先拉高熄灭 */
  HAL_GPIO_WritePin(APP_LED_PORT, APP_LED_PIN, GPIO_PIN_SET);
}

void app_loop(void)
{
  HAL_GPIO_TogglePin(APP_LED_PORT, APP_LED_PIN);
  HAL_Delay(APP_BLINK_MS);
}
