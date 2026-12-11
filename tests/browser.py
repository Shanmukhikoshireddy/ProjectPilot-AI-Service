import os
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.getenv("CHROME"), args=["--no-proxy-server"]
    )
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    page.goto(os.getenv("PILOT_TEST_URL", "http://127.0.0.1:3000"))
    txt = lambda x: page.get_by_text(x, exact=False).first
    click = lambda x: txt(x).click(timeout=10000)
    expect(txt("Demo date")).to_be_visible()
    page.wait_for_timeout(900)
    page.screenshot(path="dashboard.png")
    click("Dashboard and export")
    click("Analyze and recommend")
    click("Evidence & calculation")
    expect(txt("FIN-104")).to_be_visible()
    click("Offer story")
    click("Record pending offer")
    expect(txt("Offer recorded")).to_be_visible()
    page.reload()
    click("Pending offers")
    page.get_by_label("Inbox").select_option("dev-priya")
    expect(txt("Simulation ").last).to_be_visible()
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("button", name="Overview").click()
    assert page.evaluate("document.documentElement.scrollWidth<=390")
    print("Browser flow passed")
    if not os.getenv("PILOT_TEST_URL"):
        page.set_viewport_size({"width": 1440, "height": 960})
        click("New item")
        page.locator("[name=title]").fill("Investigate incorrect totals")
        page.locator("[name=description]").fill(
            "Dashboard and exported ledger totals differ."
        )
        click("Save and open")
        page.get_by_label("Confirmed effort").fill("6")
        page.route("**/analysis/**", lambda r: r.abort())
        click("Analyze and recommend")
        expect(page.get_by_role("alert").first).to_contain_text("stale")
        page.unroute("**/analysis/**")
        click("Analyze and recommend")
        expect(txt("Priya Nair")).to_be_visible()
        page.get_by_label("Confirmed effort").fill("7")
        expect(txt("Recommended owners")).not_to_be_visible()
        print("Manual story and recovery passed")
