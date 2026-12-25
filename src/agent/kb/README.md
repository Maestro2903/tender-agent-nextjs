# Demo Furniture Works (fictional)

This knowledge base is a fictional demo for the tender agent. The client name,
turnover, years of operation, Udyam number, certifications, capacity, prices
and catalogue are illustrative; they do not represent a real business or
certification. `UDYAM-XX-00-0000000` is intentionally a dummy identifier.

- `client.json`: the starting company record. The live record is edited on the
  Company page and saved in Postgres; the gates, System 1 and Ask read the saved one.
- `catalogue.json`: products for schools, hospitals, offices, hostels and labs.
  System 1 scores every tender against the products that match it here.
- `public/kb/models/<id>.glb` and `public/kb/images/<id>.png`: a 3D
  model at the product's real size and a thumbnail, shown next to matching tenders. Built by
  `scripts/models/build.py`; seven come from an MIT-licensed collection (`public/kb/models/LICENSE.txt`).

Standards are listed only where a product-type reference was verified from an
authoritative BIS source. A listed standard is not evidence that any real
product or manufacturer is certified. Empty `standards` arrays mean no standard
has been asserted for that catalogue item.

Dimensions are millimetres in the catalogue and metres in the GLB files, with
Y up and the origin at the floor centre.

To use the agent for a real client, enter the client's record and upload its
documents on the Company page, and replace `catalogue.json` (plus the models and
images) with its own products, then redeploy.
