# Reference values

The `.json` files here are results from R, used as the expected values in the
statistics tests. Each is written by the `.R` script of the same name:

```bash
Rscript test/reference/meta.R > test/reference/meta.json
```

Packages: metafor, meta, survival, cmprsk, pROC, multcomp, DescTools, dunn.test,
jsonlite. Do not edit the JSON by hand: change the script and run it again.
