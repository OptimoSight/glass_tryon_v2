<?php

namespace Drupal\glass_tryon\Plugin\Block;

use Drupal\Core\Block\BlockBase;
use Drupal\Core\Form\FormStateInterface;

/**
 * @Block(id = "glass_tryon_block", admin_label = @Translation("Virtual try-on"))
 */
class TryOnBlock extends BlockBase {

  public function defaultConfiguration() {
    return ['app_url' => '/libraries/glass-tryon/', 'sku' => '', 'glb' => '', 'label' => 'Try on virtually', 'inline' => FALSE];
  }

  public function blockForm($form, FormStateInterface $form_state) {
    $c = $this->getConfiguration();
    $form['app_url'] = ['#type' => 'textfield', '#title' => $this->t('App URL (HTTPS, trailing slash)'), '#default_value' => $c['app_url']];
    $form['sku'] = ['#type' => 'textfield', '#title' => $this->t('Built-in style id'), '#default_value' => $c['sku']];
    $form['glb'] = ['#type' => 'textfield', '#title' => $this->t('GLB URL'), '#default_value' => $c['glb']];
    $form['label'] = ['#type' => 'textfield', '#title' => $this->t('Button label'), '#default_value' => $c['label']];
    $form['inline'] = ['#type' => 'checkbox', '#title' => $this->t('Show inline instead of a button'), '#default_value' => $c['inline']];
    return $form;
  }

  public function blockSubmit($form, FormStateInterface $form_state) {
    foreach (['app_url', 'sku', 'glb', 'label', 'inline'] as $k) { $this->configuration[$k] = $form_state->getValue($k); }
  }

  public function build() {
    $c = $this->getConfiguration();
    $attrs = ['data-tryon-base' => $c['app_url']];
    if ($c['sku']) { $attrs['data-tryon-sku'] = $c['sku']; }
    if ($c['glb']) { $attrs['data-tryon-glb'] = $c['glb']; }
    if ($c['inline']) { $attrs['data-tryon-inline'] = ''; $attrs['style'] = 'height:520px'; }
    return [
      '#type' => 'html_tag',
      '#tag' => $c['inline'] ? 'div' : 'button',
      '#attributes' => $attrs + ($c['inline'] ? [] : ['type' => 'button', 'class' => ['button', 'glass-tryon-btn']]),
      '#value' => $c['inline'] ? '' : $c['label'],
      '#attached' => ['library' => ['glass_tryon/embed']],
    ];
  }
}
