import os
from PIL import Image, ImageDraw

def create_tab_vault_icon(size):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    
    bg_radius = max(2, size // 5)
    draw.rounded_rectangle([0, 0, size, size], radius=bg_radius, fill=(15, 23, 42, 255)) # Dark slate
    
    padding = max(1, size // 8)
    w = size - 2 * padding
    h = size - 2 * padding
    
    mid_x = size // 2
    mid_y = size // 2
    
    # Outer Vault Ring (Cyan 500)
    outer_r = max(3, size // 3)
    draw.ellipse([mid_x - outer_r, mid_y - outer_r, mid_x + outer_r, mid_y + outer_r], fill=(14, 165, 233, 255))
    
    # Inner Cutout (Slate)
    inner_r = max(2, outer_r - max(1, size // 10))
    draw.ellipse([mid_x - inner_r, mid_y - inner_r, mid_x + inner_r, mid_y + inner_r], fill=(15, 23, 42, 255))
    
    # Center Vault Lock / Tab stack symbol (Indigo accent)
    tab_w = max(2, size // 4)
    tab_h = max(2, size // 6)
    draw.rounded_rectangle([mid_x - tab_w//2, mid_y - tab_h, mid_x + tab_w//2, mid_y + tab_h//2], radius=max(1, size//20), fill=(99, 102, 241, 255))
    
    # Keyhole slot
    slot_w = max(1, size // 16)
    slot_h = max(2, size // 8)
    draw.rectangle([mid_x - slot_w//2, mid_y - slot_h//2, mid_x + slot_w//2, mid_y + slot_h//2], fill=(255, 255, 255, 255))
    
    return img

def main():
    icons_dir = "/Users/sreeramlagisetty/Desktop/tab-vault/icons"
    os.makedirs(icons_dir, exist_ok=True)
    
    for s in [16, 48, 128]:
        icon = create_tab_vault_icon(s)
        icon.save(os.path.join(icons_dir, f"icon-{s}.png"), "PNG")
        print(f"Generated Tab Vault icon-{s}.png")

if __name__ == "__main__":
    main()
