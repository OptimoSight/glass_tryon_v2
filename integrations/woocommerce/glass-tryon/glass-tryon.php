<?php
/**
 * Plugin Name: Glass Try-On
 * Description: Virtual glasses try-on (Web AR) for WooCommerce products and any page. Shortcode: [glass_tryon sku="aviator" color="gold-g15"].
 * Version: 1.0.0
 * Requires PHP: 7.4
 */
if (!defined('ABSPATH')) exit;

/** The built app (Vite `dist/` folder) lives in ./app — or point "App URL" at a CDN/host in Settings → Glass Try-On. */
function gt_app_url() {
    $u = get_option('gt_app_url');
    return trailingslashit($u ? $u : plugins_url('app/', __FILE__));
}

function gt_enqueue() {
    wp_enqueue_script('glass-tryon-embed', gt_app_url() . 'embed.js', [], '1.0.0', ['strategy' => 'defer', 'in_footer' => true]);
}

/** [glass_tryon sku="aviator" color="gold-g15" glb="https://…/frame.glb" inline="1" label="Try on" height="520"] */
add_shortcode('glass_tryon', function ($atts) {
    $a = shortcode_atts(['sku' => '', 'color' => '', 'glb' => '', 'inline' => '0', 'label' => __('Try on virtually', 'glass-tryon'), 'height' => '520'], $atts, 'glass_tryon');
    gt_enqueue();
    $attrs = ' data-tryon-base="' . esc_attr(gt_app_url()) . '"';
    if ($a['sku'])   $attrs .= ' data-tryon-sku="' . esc_attr($a['sku']) . '"';
    if ($a['color']) $attrs .= ' data-tryon-color="' . esc_attr($a['color']) . '"';
    if ($a['glb'])   $attrs .= ' data-tryon-glb="' . esc_url($a['glb']) . '"';
    if ($a['inline'] === '1') return '<div data-tryon-inline' . $attrs . ' style="height:' . intval($a['height']) . 'px"></div>';
    return '<button type="button" class="button alt glass-tryon-btn"' . $attrs . '>' . esc_html($a['label']) . '</button>';
});

/** WooCommerce: per-product fields (General tab) + button under "Add to cart". */
add_action('woocommerce_product_options_general_product_data', function () {
    echo '<div class="options_group">';
    woocommerce_wp_text_input(['id' => '_gt_glb', 'label' => __('Try-on model (GLB URL)', 'glass-tryon'), 'desc_tip' => true, 'description' => __('Leave empty to disable the try-on button, or use a style id below.', 'glass-tryon')]);
    woocommerce_wp_text_input(['id' => '_gt_sku', 'label' => __('Try-on style id', 'glass-tryon'), 'desc_tip' => true, 'description' => __('wayfarer, bold, round, aviator, club, panto, scholar, octagon, diva, oval', 'glass-tryon')]);
    echo '</div>';
});
add_action('woocommerce_process_product_meta', function ($id) {
    update_post_meta($id, '_gt_glb', esc_url_raw($_POST['_gt_glb'] ?? ''));
    update_post_meta($id, '_gt_sku', sanitize_key($_POST['_gt_sku'] ?? ''));
});
add_action('woocommerce_after_add_to_cart_button', function () {
    global $product; if (!$product) return;
    $glb = get_post_meta($product->get_id(), '_gt_glb', true); $sku = get_post_meta($product->get_id(), '_gt_sku', true);
    if (!$glb && !$sku) return;
    echo do_shortcode(sprintf('[glass_tryon sku="%s" glb="%s"]', esc_attr($sku), esc_url($glb)));
}, 20);

/** Settings → Glass Try-On */
add_action('admin_init', function () {
    register_setting('general', 'gt_app_url', ['type' => 'string', 'sanitize_callback' => 'esc_url_raw']);
    add_settings_field('gt_app_url', __('Glass Try-On app URL', 'glass-tryon'), function () {
        echo '<input type="url" class="regular-text" name="gt_app_url" value="' . esc_attr(get_option('gt_app_url')) . '" placeholder="' . esc_attr(plugins_url('app/', __FILE__)) . '"><p class="description">Must be HTTPS (camera access). Leave empty to use the bundled <code>app/</code> folder.</p>';
    }, 'general');
});
