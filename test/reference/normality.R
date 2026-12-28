# Reference values for test/stats/normality.test.ts.
#   Rscript test/reference/normality.R > test/reference/normality.json
suppressPackageStartupMessages(library(jsonlite))
set.seed(20260)
one <- function(x) { t <- shapiro.test(x); list(x = x, w = unname(t$statistic), p = t$p.value) }
r <- function(x, d = 4) round(x, d)
out <- list(
  three = one(c(1.2, 3.4, 3.9)),
  threeEven = one(c(1, 2, 3)),
  four = one(c(2.1, 2.2, 2.9, 5.6)),
  five = one(c(10, 11, 11, 12, 30)),
  six = one(r(rnorm(6))),
  eleven = one(r(rexp(11))),
  twelve = one(r(rnorm(12, 5, 2))),
  ties = one(round(rnorm(40, 10, 2))),
  heights = one(datasets::women$height),
  skewed = one(r(exp(rnorm(60)))),
  normal = one(r(rnorm(150, 100, 15), 2)),
  heavy = one(r(rt(400, 3))),
  large = one(r(runif(3000), 3)),
  outlier = one(c(r(rnorm(29)), 9)),
  binary = one(rep(c(0, 1), c(12, 9)))
)
cat(toJSON(out, digits = NA, auto_unbox = TRUE, null = "null"))
